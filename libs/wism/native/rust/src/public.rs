use std::collections::{HashMap, HashSet};

use wism_graph::{Edge, FileId, Name, Position, Target};

use crate::manifest::Package;
use crate::modules::{CodeFile, ModuleNode, Modules};
use crate::path::SEPARATOR;
use crate::paths::Names;
use crate::syntax::{ImportKind, ScopeId, Visibility};

const CRATE: &str = "crate";

struct Public<'t> {
    modules: &'t Modules<'t>,
    open: HashSet<ModuleNode>,
}

impl<'t> Public<'t> {
    fn new(modules: &'t Modules<'t>, names: &Names<'t>, roots: Vec<ModuleNode>) -> Self {
        let mut open = HashSet::new();
        let mut waiting = roots;
        while let Some(node) = waiting.pop() {
            if modules.is_test(node) || !open.insert(node) {
                continue;
            }
            waiting.extend(modules.open_children(node));
            for (site, _) in modules.open_imports(node) {
                let handed_on = names.import(site).iter();
                let whole = handed_on.filter(|one| one.rest.is_empty());
                waiting.extend(whole.map(|one| one.node));
            }
        }
        Self { modules, open }
    }

    fn names(&self, node: ModuleNode, file: &CodeFile<'t>) -> Vec<Name> {
        let items = file.code.items().iter();
        let items = items.filter(|item| item.visibility == Visibility::Open && !item.is_test);
        let scopes = self.modules.scopes_of(node);
        let scopes = scopes.filter(|scope| self.open.contains(scope));
        let imports: Vec<_> = scopes
            .flat_map(|scope| self.modules.open_imports(scope))
            .map(|(_, import)| import)
            .collect();
        let every = imports
            .iter()
            .any(|import| matches!(import.kind, ImportKind::Glob));
        let bound = imports.iter().filter_map(|import| match import.kind {
            ImportKind::Named(name) => name,
            ImportKind::Glob => None,
        });
        let mut known = HashSet::new();
        items
            .filter_map(|item| item.name)
            .chain(bound)
            .filter(|name| known.insert(*name))
            .map(Name::used)
            .chain(every.then(Name::every))
            .collect()
    }

    fn edge(&self, from: FileId, node: ModuleNode, file: &CodeFile<'t>) -> Option<Edge> {
        let names = self.names(node, file);
        if names.is_empty() {
            return None;
        }
        let module = self.modules.path_of(node);
        let specifier = if module.is_empty() {
            CRATE.to_owned()
        } else {
            [CRATE, &module].join(SEPARATOR)
        };
        Some(Edge {
            from,
            specifier,
            target: Target::Module {
                crate_file: self.modules.crate_of(node).to_owned(),
                from: String::new(),
                module,
                item: String::new(),
                file: Some(file.source.file()),
            },
            at: Position::START,
            names,
            is_test: false,
        })
    }
}

pub fn edges<'t>(
    modules: &'t Modules<'t>,
    names: &Names<'t>,
    files: &[CodeFile<'t>],
    packages: &[Package],
) -> Vec<Edge> {
    let packages = packages.iter().filter(|package| package.has_targets());
    let libraries: HashMap<&str, FileId> = packages
        .map(|package| (package.library(), package.file()))
        .collect();
    let nodes: Vec<(ModuleNode, &CodeFile<'t>)> = files
        .iter()
        .enumerate()
        .flat_map(|(index, file)| {
            let nodes = modules.nodes_of(index, ScopeId::FILE);
            nodes.map(move |node| (node, file))
        })
        .filter(|(node, _)| libraries.contains_key(modules.crate_of(*node)))
        .collect();
    let roots = nodes.iter().map(|(node, _)| *node);
    let roots = roots.filter(|node| modules.parent(*node).is_none());
    let public = Public::new(modules, names, roots.collect());
    nodes
        .into_iter()
        .filter(|(node, _)| public.open.contains(node))
        .filter_map(|(node, file)| {
            let from = *libraries.get(modules.crate_of(node))?;
            public.edge(from, node, file)
        })
        .collect()
}
