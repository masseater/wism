use std::borrow::Cow;
use std::collections::HashMap;

use wism_graph::Source;

use crate::manifest::Package;
use crate::path::{EXTENSION, INDEX, SEPARATOR, ancestors, join, normalize, parent};
use crate::syntax::{
    Candidate, ChildFile, Import, ImportId, ImportKind, Meaning, RustFile, ScopeId, ScopeKind,
    Visibility,
};

#[derive(Debug)]
pub struct CodeFile<'t> {
    pub source: &'t Source,
    pub code: RustFile<'t>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ModuleNode(usize);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ImportSite {
    pub node: ModuleNode,
    import: ImportId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    Followed,
    Kept,
    Hidden,
}

#[derive(Clone, Copy)]
enum NodeKind<'t> {
    Root {
        file: &'t str,
    },
    Module {
        name: &'t str,
        visibility: Visibility,
    },
    Block,
}

#[derive(Clone, Copy)]
struct Code {
    file: usize,
    scope: ScopeId,
    slots: usize,
}

struct Folder<'t> {
    by_name: Cow<'t, str>,
    by_attribute: Cow<'t, str>,
}

struct Node<'t> {
    kind: NodeKind<'t>,
    parent: Option<ModuleNode>,
    root: ModuleNode,
    children: HashMap<&'t str, Vec<ModuleNode>>,
    code: Option<Code>,
    is_test: bool,
    folders: Vec<Folder<'t>>,
}

enum Spot {
    File(String),
    Stem(String),
}

struct ModuleFile<'t> {
    file: usize,
    folder: &'t str,
    is_test: bool,
}

pub struct Modules<'t> {
    files: &'t [CodeFile<'t>],
    at: HashMap<&'t str, usize>,
    nodes: Vec<Node<'t>>,
    of_file: Vec<Vec<ModuleNode>>,
    slots: usize,
}

fn folder_below(path: &str) -> &str {
    let stem = path.strip_suffix(EXTENSION).unwrap_or(path);
    stem.strip_suffix(INDEX)
        .and_then(|folder| folder.strip_suffix('/'))
        .unwrap_or(stem)
}

impl<'t> Modules<'t> {
    pub fn new(files: &'t [CodeFile<'t>], packages: &'t [Package]) -> Self {
        let paths = files.iter().enumerate();
        let mut modules = Self {
            files,
            at: paths
                .map(|(file, read)| (read.source.path(), file))
                .collect(),
            nodes: Vec::new(),
            of_file: vec![Vec::new(); files.len()],
            slots: 0,
        };
        let dirs: HashMap<&str, usize> = packages
            .iter()
            .enumerate()
            .map(|(index, package)| (package.dir(), index))
            .collect();
        let owners: Vec<Option<usize>> = files
            .iter()
            .map(|file| ancestors(file.source.path()).find_map(|dir| dirs.get(dir).copied()))
            .collect();
        let mut owned: Vec<Vec<&str>> = vec![Vec::new(); packages.len()];
        for (file, owner) in files.iter().zip(&owners) {
            if let Some(owner) = owner {
                owned[*owner].push(file.source.path());
            }
        }
        let mut trunks: Vec<Option<ModuleNode>> = packages
            .iter()
            .zip(&owned)
            .map(|(package, owned)| modules.plant_roots(package, owned))
            .collect();
        modules.plant_rest(packages, &owners, &mut trunks);
        modules
    }

    pub const fn slots(&self) -> usize {
        self.slots
    }

    pub fn slot(&self, site: ImportSite) -> Option<usize> {
        let code = self.node(site.node).code?;
        Some(code.slots + site.import.index())
    }

    pub fn sites(&self, file: usize, import: ImportId) -> impl Iterator<Item = ImportSite> + '_ {
        let scope = self.files[file].code.import(import).written.scope;
        self.nodes_of(file, scope)
            .map(move |node| ImportSite { node, import })
    }

    pub fn nodes_of(&self, file: usize, scope: ScopeId) -> impl Iterator<Item = ModuleNode> + '_ {
        let nodes = self.of_file[file].iter();
        nodes.map(move |first| ModuleNode(first.0 + scope.index()))
    }

    pub fn path_of(&self, node: ModuleNode) -> String {
        self.named(self.up(node)).join(SEPARATOR)
    }

    pub fn root(&self, node: ModuleNode) -> ModuleNode {
        self.node(node).root
    }

    pub fn crate_of(&self, node: ModuleNode) -> &'t str {
        match self.node(self.root(node)).kind {
            NodeKind::Root { file } => file,
            NodeKind::Module { .. } | NodeKind::Block => "",
        }
    }

    pub fn is_test(&self, node: ModuleNode) -> bool {
        self.node(node).is_test
    }

    pub fn is_test_file(&self, file: usize) -> bool {
        let mut nodes = self.nodes_of(file, ScopeId::FILE);
        nodes.all(|node| self.is_test(node))
    }

    pub fn scopes_of(&self, file: ModuleNode) -> impl Iterator<Item = ModuleNode> + use<'t> {
        let inner = self.code(file).map(|(code, _)| code.inner_scopes());
        let inner = inner.into_iter().flatten();
        std::iter::once(file).chain(inner.map(move |(id, _)| ModuleNode(file.0 + id.index())))
    }

    pub fn open_children(&self, node: ModuleNode) -> impl Iterator<Item = ModuleNode> + '_ {
        let children = self.node(node).children.values().flatten().copied();
        children.filter(|child| {
            matches!(
                self.node(*child).kind,
                NodeKind::Module {
                    visibility: Visibility::Open,
                    ..
                }
            )
        })
    }

    pub fn open_imports(
        &self,
        node: ModuleNode,
    ) -> impl Iterator<Item = (ImportSite, &'t Import<'t>)> + use<'t> {
        let code = self.code(node).into_iter();
        code.flat_map(move |(code, scope)| {
            let open = code.imports().filter(move |(_, import)| {
                let written = &import.written;
                import.visibility == Visibility::Open && written.scope == scope && !written.is_test
            });
            open.map(move |(id, import)| (ImportSite { node, import: id }, import))
        })
    }

    pub fn place(&self, node: ModuleNode) -> Option<(usize, ScopeId)> {
        let Code { file, scope, .. } = self.node(node).code?;
        Some((file, scope))
    }

    pub fn parent(&self, node: ModuleNode) -> Option<ModuleNode> {
        self.node(node).parent
    }

    pub fn module_of_file(&self, node: ModuleNode) -> ModuleNode {
        let code = self.node(node).code;
        code.map_or(node, |code| ModuleNode(node.0 - code.scope.index()))
    }

    pub fn names_between(&self, outer: ModuleNode, node: ModuleNode) -> Vec<&'t str> {
        self.named(self.up(node).take_while(|node| *node != outer))
    }

    pub fn module(&self, node: ModuleNode) -> ModuleNode {
        self.up(node)
            .find(|node| !matches!(self.node(*node).kind, NodeKind::Block))
            .unwrap_or(node)
    }

    pub fn file(&self, node: ModuleNode) -> Option<&'t CodeFile<'t>> {
        self.file_of(node).map(|file| &self.files[file])
    }

    pub fn is_inside(&self, node: ModuleNode, outer: ModuleNode) -> bool {
        self.up(node).any(|node| node == outer)
    }

    pub fn is_private(&self, node: ModuleNode) -> bool {
        matches!(
            self.node(node).kind,
            NodeKind::Module {
                visibility: Visibility::Private,
                ..
            }
        )
    }

    pub fn children(&self, node: ModuleNode, name: &str) -> &[ModuleNode] {
        self.node(node)
            .children
            .get(name)
            .map_or(&[], Vec::as_slice)
    }

    pub fn meanings<'n>(
        &self,
        node: ModuleNode,
        name: &'n str,
        from: ModuleNode,
    ) -> impl Iterator<Item = Meaning<ImportSite>> + use<'n, 't> {
        let code = self.code(node);
        let meanings = code.map(|(code, scope)| code.meanings(scope, name));
        let is_inside = self.is_inside(from, node);
        meanings
            .into_iter()
            .flatten()
            .filter(move |(meaning, is_public)| {
                let is_item = matches!(meaning, Meaning::Type | Meaning::Value);
                is_inside || *is_public || !is_item
            })
            .map(move |(meaning, _)| meaning.at(|import| ImportSite { node, import }))
    }

    pub fn globs(&self, node: ModuleNode) -> impl Iterator<Item = ImportSite> + use<'t> {
        let globs = self.code(node).map(|(code, scope)| code.globs(scope));
        globs
            .into_iter()
            .flatten()
            .map(move |import| ImportSite { node, import })
    }

    pub fn is_glob(&self, site: ImportSite) -> bool {
        self.import(site)
            .is_some_and(|import| matches!(import.kind, ImportKind::Glob))
    }

    pub fn access(&self, site: ImportSite, from: ModuleNode) -> Access {
        if self.file_of(site.node) == self.file_of(from) {
            Access::Followed
        } else if self
            .import(site)
            .is_some_and(|import| import.visibility.is_public())
        {
            Access::Kept
        } else if self.is_inside(from, site.node) {
            Access::Followed
        } else {
            Access::Hidden
        }
    }

    fn import(&self, site: ImportSite) -> Option<&'t Import<'t>> {
        let (code, _) = self.code(site.node)?;
        Some(code.import(site.import))
    }

    fn code(&self, node: ModuleNode) -> Option<(&'t RustFile<'t>, ScopeId)> {
        let (file, scope) = self.place(node)?;
        Some((&self.files[file].code, scope))
    }

    fn file_of(&self, node: ModuleNode) -> Option<usize> {
        self.place(node).map(|(file, _)| file)
    }

    fn node(&self, node: ModuleNode) -> &Node<'t> {
        &self.nodes[node.0]
    }

    fn named(&self, inner_first: impl Iterator<Item = ModuleNode>) -> Vec<&'t str> {
        let mut names: Vec<&str> = inner_first
            .filter_map(|node| match self.node(node).kind {
                NodeKind::Module { name, .. } => Some(name),
                NodeKind::Root { .. } | NodeKind::Block => None,
            })
            .collect();
        names.reverse();
        names
    }

    fn up(&self, node: ModuleNode) -> impl Iterator<Item = ModuleNode> + '_ {
        std::iter::successors(Some(node), |node| self.node(*node).parent)
    }

    fn plant_roots(&mut self, package: &Package, owned: &[&str]) -> Option<ModuleNode> {
        let mut trunk = None;
        for root in package.roots(owned) {
            let Some(&file) = self.at.get(root.as_str()) else {
                continue;
            };
            let is_root = |node: &ModuleNode| self.parent(*node).is_none();
            if self.of_file[file].iter().any(is_root) {
                continue;
            }
            let node = self.plant_root(file);
            if trunk.is_none() && package.names_of(&root).is_some() {
                trunk = Some(node);
            }
        }
        trunk
    }

    fn plant_rest(
        &mut self,
        packages: &'t [Package],
        owners: &[Option<usize>],
        trunks: &mut [Option<ModuleNode>],
    ) {
        let files = self.files;
        let mut order: Vec<usize> = (0..files.len())
            .filter(|file| self.of_file[*file].is_empty())
            .collect();
        order.sort_by_cached_key(|file| {
            let path = files[*file].source.path();
            (folder_below(path).matches('/').count(), path)
        });
        for file in order {
            if !self.of_file[file].is_empty() {
                continue;
            }
            let names = owners[file].and_then(|owner| {
                let names = packages[owner].names_of(files[file].source.path())?;
                Some((owner, names))
            });
            if let Some((owner, names)) = names {
                let library = packages[owner].library();
                let trunk = *trunks[owner]
                    .get_or_insert_with(|| self.add(None, NodeKind::Root { file: library }, None));
                self.plant_by_path(file, trunk, &names);
            } else {
                self.plant_root(file);
            }
        }
    }

    fn plant_root(&mut self, file: usize) -> ModuleNode {
        let path = self.files[file].source.path();
        let root = ModuleFile {
            file,
            folder: parent(path),
            is_test: false,
        };
        self.plant(&root, None, NodeKind::Root { file: path }, &mut Vec::new())
    }

    fn plant_by_path(&mut self, file: usize, trunk: ModuleNode, names: &[&'t str]) {
        let Some((name, above)) = names.split_last() else {
            self.plant_root(file);
            return;
        };
        let module_of = |name| NodeKind::Module {
            name,
            visibility: Visibility::Restricted,
        };
        let holder = above.iter().fold(trunk, |node, name| {
            let known = self.children(node, name).first().copied();
            known.unwrap_or_else(|| {
                let missing = self.add(Some(node), module_of(name), None);
                self.list(node, name, missing);
                missing
            })
        });
        let is_listed = self.children(holder, name).is_empty();
        let folder = folder_below(self.files[file].source.path());
        let found = ModuleFile {
            file,
            folder,
            is_test: false,
        };
        let node = self.plant(&found, Some(holder), module_of(name), &mut Vec::new());
        if is_listed {
            self.list(holder, name, node);
        }
    }

    fn add(
        &mut self,
        parent: Option<ModuleNode>,
        kind: NodeKind<'t>,
        code: Option<Code>,
    ) -> ModuleNode {
        let node = ModuleNode(self.nodes.len());
        self.nodes.push(Node {
            kind,
            parent,
            root: parent.map_or(node, |parent| self.root(parent)),
            children: HashMap::new(),
            code,
            is_test: parent.is_some_and(|parent| self.is_test(parent)),
            folders: Vec::new(),
        });
        node
    }

    fn list(&mut self, parent: ModuleNode, name: &'t str, node: ModuleNode) {
        let children = &mut self.nodes[parent.0].children;
        children.entry(name).or_default().push(node);
    }

    fn plant(
        &mut self,
        found: &ModuleFile<'t>,
        parent: Option<ModuleNode>,
        kind: NodeKind<'t>,
        above: &mut Vec<usize>,
    ) -> ModuleNode {
        let ModuleFile {
            file,
            folder,
            is_test,
        } = *found;
        let CodeFile { source, code } = &self.files[file];
        let slots = self.slots;
        self.slots += code.import_count();
        let in_scope = |scope| Some(Code { file, scope, slots });
        let first = self.add(parent, kind, in_scope(ScopeId::FILE));
        self.nodes[first.0].is_test |= is_test || code.is_test();
        self.nodes[first.0].folders.push(Folder {
            by_name: Cow::Borrowed(folder),
            by_attribute: Cow::Borrowed(crate::path::parent(source.path())),
        });
        self.of_file[file].push(first);
        for (id, scope) in code.inner_scopes() {
            let outer = ModuleNode(first.0 + scope.outer.index());
            match &scope.kind {
                ScopeKind::File | ScopeKind::Block => {
                    self.add(Some(outer), NodeKind::Block, in_scope(id));
                }
                ScopeKind::Inline {
                    name,
                    candidates,
                    visibility,
                } => {
                    let folders = self.folders(outer, name, candidates);
                    let kind = NodeKind::Module {
                        name,
                        visibility: *visibility,
                    };
                    let node = self.add(Some(outer), kind, in_scope(id));
                    self.nodes[node.0].folders = folders;
                    self.list(outer, name, node);
                }
            }
        }
        above.push(file);
        let mut missing = Vec::new();
        for child in code.children() {
            let holder = ModuleNode(first.0 + child.scope.index());
            let kind = NodeKind::Module {
                name: child.name,
                visibility: child.visibility,
            };
            let files = self.files_of(holder, child);
            if files.is_empty() {
                missing.push((holder, child.name, kind));
            }
            for found in files {
                if !above.contains(&found.file) {
                    let node = self.plant(&found, Some(holder), kind, above);
                    self.list(holder, child.name, node);
                }
            }
        }
        above.pop();
        for (holder, name, kind) in missing {
            if self.children(holder, name).is_empty() {
                let node = self.add(Some(holder), kind, None);
                self.list(holder, name, node);
            }
        }
        first
    }

    fn spots<'r>(
        &'r self,
        holder: ModuleNode,
        name: &'r str,
        candidates: &'r [Candidate<'_>],
    ) -> impl Iterator<Item = Spot> + 'r {
        let folders = &self.node(self.module(holder)).folders;
        candidates.iter().flat_map(move |candidate| {
            folders.iter().filter_map(move |folder| match candidate {
                Candidate::Path(path) => {
                    normalize(&join(&folder.by_attribute, path)).map(Spot::File)
                }
                Candidate::ByName => Some(Spot::Stem(join(&folder.by_name, name))),
            })
        })
    }

    fn folders(
        &self,
        outer: ModuleNode,
        name: &str,
        candidates: &[Candidate<'_>],
    ) -> Vec<Folder<'t>> {
        self.spots(outer, name, candidates)
            .map(|(Spot::File(own) | Spot::Stem(own))| Folder {
                by_name: Cow::Owned(own.clone()),
                by_attribute: Cow::Owned(own),
            })
            .collect()
    }

    fn files_of(&self, holder: ModuleNode, child: &ChildFile<'_>) -> Vec<ModuleFile<'t>> {
        self.spots(holder, child.name, &child.candidates)
            .filter_map(|spot| match spot {
                Spot::File(path) => {
                    let (file, path) = self.found(&path)?;
                    Some(ModuleFile {
                        file,
                        folder: parent(path),
                        is_test: child.is_test,
                    })
                }
                Spot::Stem(stem) => {
                    let (file, path) = self
                        .found(&format!("{stem}{EXTENSION}"))
                        .or_else(|| self.found(&format!("{stem}/{INDEX}{EXTENSION}")))?;
                    Some(ModuleFile {
                        file,
                        folder: &path[..stem.len()],
                        is_test: child.is_test,
                    })
                }
            })
            .collect()
    }

    fn found(&self, path: &str) -> Option<(usize, &'t str)> {
        let (path, file) = self.at.get_key_value(path)?;
        Some((*file, path))
    }
}
