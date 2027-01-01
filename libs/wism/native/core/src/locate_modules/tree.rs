use std::borrow::Cow;
use std::collections::HashMap;

use crate::import::FileModule;
use crate::read_rust::{ChildFile, Import, Meaning, Places, RustFile, ScopeKind, Written};
use crate::text::{ancestors, join, normalize, parent};

use super::manifest::Package;

const EXTENSION: &str = ".rs";
const INDEX: &str = "/mod.rs";
const SEPARATOR: &str = "::";

#[derive(Debug)]
pub struct RustSource<'t> {
    pub index: usize,
    pub path: &'t str,
    pub text: &'t str,
    pub read: RustFile<'t>,
}

type Place = (usize, usize);

#[derive(Debug)]
pub struct Node<'t> {
    pub parent: Option<usize>,
    pub root: usize,
    pub children: HashMap<&'t str, Vec<usize>>,
    pub is_private: bool,
    name: Option<&'t str>,
    place: Option<Place>,
    is_block: bool,
    folders: Vec<Folder<'t>>,
}

#[derive(Debug)]
struct Folder<'t> {
    by_name: Cow<'t, str>,
    by_attribute: Cow<'t, str>,
}

#[derive(Default)]
struct Seat<'t> {
    parent: Option<usize>,
    name: Option<&'t str>,
    is_hidden: bool,
    is_private: bool,
    place: Option<Place>,
    folders: Vec<Folder<'t>>,
}

struct Found<'t> {
    file: usize,
    dir: &'t str,
}

pub struct Tree<'t> {
    sources: &'t [RustSource<'t>],
    files: HashMap<&'t str, usize>,
    nodes: Vec<Node<'t>>,
    seats: Vec<Vec<usize>>,
}

fn dir_below(path: &str) -> &str {
    if path.ends_with(INDEX) {
        parent(path)
    } else {
        path.strip_suffix(EXTENSION).unwrap_or(path)
    }
}

impl<'t> Tree<'t> {
    pub fn new(sources: &'t [RustSource<'t>], packages: &[Package]) -> Self {
        let mut tree = Self {
            sources,
            files: sources
                .iter()
                .enumerate()
                .map(|(index, source)| (source.path, index))
                .collect(),
            nodes: Vec::new(),
            seats: vec![Vec::new(); sources.len()],
        };
        let dirs: HashMap<&str, usize> = packages
            .iter()
            .enumerate()
            .map(|(index, package)| (package.dir(), index))
            .collect();
        let owners: Vec<Option<usize>> = sources
            .iter()
            .map(|source| ancestors(source.path).find_map(|dir| dirs.get(dir).copied()))
            .collect();
        let mut owned: Vec<Vec<&str>> = vec![Vec::new(); packages.len()];
        for (source, owner) in sources.iter().zip(&owners) {
            if let Some(owner) = owner {
                owned[*owner].push(source.path);
            }
        }
        let mut trunks: Vec<Option<usize>> = packages
            .iter()
            .zip(&owned)
            .map(|(package, owned)| tree.plant_roots(package, owned))
            .collect();
        tree.plant_rest(packages, &owners, &mut trunks);
        tree
    }

    pub fn modules(&self) -> Vec<FileModule> {
        self.sources
            .iter()
            .zip(&self.seats)
            .filter_map(|(source, seats)| {
                Some(FileModule {
                    file: source.index,
                    path: self.path_of(*seats.first()?, &[]),
                })
            })
            .collect()
    }

    pub fn path_of(&self, node: usize, rest: &[&str]) -> String {
        let mut names: Vec<&str> = self
            .up(node)
            .filter_map(|node| self.nodes[node].name)
            .collect();
        names.reverse();
        names.extend_from_slice(rest);
        names.join(SEPARATOR)
    }

    pub fn node(&self, node: usize) -> &Node<'t> {
        &self.nodes[node]
    }

    pub const fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn place(&self, node: usize) -> Option<(&'t RustFile<'t>, usize)> {
        let (file, scope) = self.nodes[node].place?;
        Some((&self.sources[file].read, scope))
    }

    pub fn meanings(&self, node: usize, name: &str) -> impl Iterator<Item = Meaning> + 't {
        self.place(node)
            .map_or(&[][..], |(file, scope)| file.bounds(scope, name))
            .iter()
            .map(|bound| bound.meaning)
    }

    pub fn globs(&self, node: usize) -> impl Iterator<Item = usize> + 't {
        self.place(node)
            .into_iter()
            .flat_map(|(file, scope)| file.globs(scope))
    }

    pub fn import(&self, node: usize, index: usize) -> Option<&'t Import> {
        self.sources[self.file_of(node)?].read.imports.get(index)
    }

    pub fn nodes_of(&self, file: usize, written: &Written) -> impl Iterator<Item = usize> + '_ {
        let scope = written.scope;
        self.seats[file].iter().map(move |first| first + scope)
    }

    pub fn file_of(&self, node: usize) -> Option<usize> {
        self.up(node)
            .find_map(|node| self.nodes[node].place)
            .map(|(file, _)| file)
    }

    pub fn module_of(&self, node: usize) -> usize {
        self.up(node)
            .find(|node| !self.nodes[*node].is_block)
            .unwrap_or(node)
    }

    pub fn is_inside(&self, node: usize, outer: usize) -> bool {
        self.up(node).any(|node| node == outer)
    }

    fn up(&self, node: usize) -> impl Iterator<Item = usize> + '_ {
        std::iter::successors(Some(node), |node| self.nodes[*node].parent)
    }

    fn plant_roots(&mut self, package: &Package, owned: &[&str]) -> Option<usize> {
        let mut trunk = None;
        for root in package.roots(owned) {
            let Some(&file) = self.files.get(root.as_str()) else {
                continue;
            };
            let is_root = |node: &usize| self.nodes[*node].parent.is_none();
            if self.seats[file].iter().any(is_root) {
                continue;
            }
            let node = self.plant_root(file);
            if trunk.is_none() && package.module_of(&root).is_some() {
                trunk = Some(node);
            }
        }
        trunk
    }

    fn plant_rest(
        &mut self,
        packages: &[Package],
        owners: &[Option<usize>],
        trunks: &mut [Option<usize>],
    ) {
        let sources = self.sources;
        let mut order: Vec<usize> = (0..sources.len())
            .filter(|file| self.seats[*file].is_empty())
            .collect();
        order.sort_by_cached_key(|file| {
            let path = sources[*file].path;
            (path.matches('/').count(), path)
        });
        for file in order {
            if !self.seats[file].is_empty() {
                continue;
            }
            let names = owners[file].and_then(|owner| {
                let names = packages[owner].module_of(sources[file].path)?;
                Some((owner, names))
            });
            if let Some((owner, names)) = names {
                let trunk = *trunks[owner].get_or_insert_with(|| self.add(Seat::default()));
                self.plant_by_path(file, trunk, &names);
            } else {
                self.plant_root(file);
            }
        }
    }

    fn plant_root(&mut self, file: usize) -> usize {
        let dir = parent(self.sources[file].path);
        self.plant(file, dir, &Seat::default(), &mut Vec::new())
    }

    fn plant_by_path(&mut self, file: usize, trunk: usize, names: &[&'t str]) {
        let Some((name, above)) = names.split_last() else {
            self.plant_root(file);
            return;
        };
        let holder = above.iter().fold(trunk, |node, name| {
            let known = self.nodes[node]
                .children
                .get(name)
                .and_then(|children| children.first().copied());
            known.unwrap_or_else(|| {
                self.add(Seat {
                    parent: Some(node),
                    name: Some(name),
                    ..Seat::default()
                })
            })
        });
        let seat = Seat {
            parent: Some(holder),
            name: Some(name),
            is_hidden: self.nodes[holder].children.contains_key(name),
            ..Seat::default()
        };
        let dir = dir_below(self.sources[file].path);
        self.plant(file, dir, &seat, &mut Vec::new());
    }

    fn add(&mut self, seat: Seat<'t>) -> usize {
        let index = self.nodes.len();
        if let (Some(parent), Some(name), false) = (seat.parent, seat.name, seat.is_hidden) {
            self.nodes[parent]
                .children
                .entry(name)
                .or_default()
                .push(index);
        }
        self.nodes.push(Node {
            parent: seat.parent,
            root: seat.parent.map_or(index, |parent| self.nodes[parent].root),
            children: HashMap::new(),
            is_private: seat.is_private,
            name: seat.name,
            place: seat.place,
            is_block: seat.parent.is_some() && seat.name.is_none(),
            folders: seat.folders,
        });
        index
    }

    fn plant(
        &mut self,
        file: usize,
        dir: &'t str,
        seat: &Seat<'t>,
        above: &mut Vec<usize>,
    ) -> usize {
        let sources = self.sources;
        let source = &sources[file];
        let first = self.add(Seat {
            place: Some((file, 0)),
            folders: vec![Folder {
                by_name: Cow::Borrowed(dir),
                by_attribute: Cow::Borrowed(parent(source.path)),
            }],
            ..*seat
        });
        self.seats[file].push(first);
        for (index, scope) in source.read.scopes.iter().enumerate().skip(1) {
            let outer = first + scope.parent;
            let seat = Seat {
                parent: Some(outer),
                place: Some((file, index)),
                ..self.seat_of(outer, &scope.kind)
            };
            self.add(seat);
        }
        above.push(file);
        for child in &source.read.children {
            let holder = first + child.scope;
            for found in self.files_of(holder, child) {
                if !above.contains(&found.file) {
                    let seat = Seat {
                        parent: Some(holder),
                        name: Some(child.name),
                        is_private: child.is_private,
                        ..Seat::default()
                    };
                    self.plant(found.file, found.dir, &seat, above);
                }
            }
        }
        above.pop();
        first
    }

    fn seat_of(&self, outer: usize, kind: &'t ScopeKind<'t>) -> Seat<'t> {
        let ScopeKind::Inline {
            name,
            places,
            is_private,
        } = kind
        else {
            return Seat::default();
        };
        let (placed, named) = self.places_of(outer, name, places);
        let folders = placed.into_iter().chain(named).map(|own| Folder {
            by_name: Cow::Owned(own.clone()),
            by_attribute: Cow::Owned(own),
        });
        Seat {
            name: Some(name),
            is_private: *is_private,
            folders: folders.collect(),
            ..Seat::default()
        }
    }

    fn places_of(
        &self,
        holder: usize,
        name: &str,
        places: &Places<'_>,
    ) -> (Vec<String>, Vec<String>) {
        let folders = &self.nodes[self.module_of(holder)].folders;
        let placed = folders.iter().flat_map(|folder| {
            let written = places.written.iter();
            written.filter_map(|place| normalize(&join(&folder.by_attribute, place)))
        });
        let named = folders.iter().filter(|_| !places.is_certain);
        (
            placed.collect(),
            named.map(|folder| join(&folder.by_name, name)).collect(),
        )
    }

    fn found(&self, path: &str) -> Option<(usize, &'t str)> {
        let file = *self.files.get(path)?;
        Some((file, self.sources[file].path))
    }

    fn files_of(&self, holder: usize, child: &ChildFile<'_>) -> Vec<Found<'t>> {
        let (placed, named) = self.places_of(holder, child.name, &child.places);
        let placed = placed.iter().filter_map(|path| {
            let (file, path) = self.found(path)?;
            Some(Found {
                file,
                dir: parent(path),
            })
        });
        let named = named.into_iter().filter_map(|mut path| {
            let len = path.len();
            path.push_str(EXTENSION);
            let (file, path) = self.found(&path).or_else(|| {
                path.truncate(len);
                path.push_str(INDEX);
                self.found(&path)
            })?;
            Some(Found {
                file,
                dir: &path[..len],
            })
        });
        placed.chain(named).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::sources_and_packages;
    use super::Tree;

    fn modules(entries: &[(&str, &str)]) -> Vec<String> {
        let (sources, packages) = sources_and_packages(entries);
        Tree::new(&sources, &packages)
            .modules()
            .into_iter()
            .map(|module| format!("{} {}", entries[module.file].0, module.path))
            .collect()
    }

    #[test]
    fn follows_the_module_declarations_from_the_roots() {
        assert_eq!(
            modules(&[
                ("kit/Cargo.toml", ""),
                (
                    "kit/src/lib.rs",
                    "mod a;\nmod b { mod c; #[path = \"x.rs\"] mod d; }\n#[path = \"odd/e.rs\"]\nmod e;\nmod r#type;\n"
                ),
                ("kit/src/a/mod.rs", "mod inner;\n"),
                ("kit/src/a/inner.rs", "mod deep;\n"),
                ("kit/src/a/inner/deep.rs", ""),
                ("kit/src/b/c.rs", ""),
                ("kit/src/b/x.rs", ""),
                ("kit/src/odd/e.rs", "mod f;\n"),
                ("kit/src/odd/f.rs", ""),
                ("kit/src/type.rs", ""),
            ]),
            [
                "kit/src/lib.rs ",
                "kit/src/a/mod.rs a",
                "kit/src/a/inner.rs a::inner",
                "kit/src/a/inner/deep.rs a::inner::deep",
                "kit/src/b/c.rs b::c",
                "kit/src/b/x.rs b::d",
                "kit/src/odd/e.rs e",
                "kit/src/odd/f.rs e::f",
                "kit/src/type.rs type",
            ]
        );
    }

    #[test]
    fn names_files_that_no_module_declares_after_their_path() {
        assert_eq!(
            modules(&[
                ("kit/Cargo.toml", ""),
                ("kit/src/lib.rs", ""),
                ("kit/src/lost/deep.rs", "mod own;\n"),
                ("kit/src/lost/deep/own.rs", ""),
                ("kit/tests/run.rs", "mod common;\n"),
                ("kit/tests/common/mod.rs", ""),
                ("kit/tests/unused/mod.rs", ""),
                ("loose.rs", ""),
            ]),
            [
                "kit/src/lib.rs ",
                "kit/src/lost/deep.rs lost::deep",
                "kit/src/lost/deep/own.rs lost::deep::own",
                "kit/tests/run.rs ",
                "kit/tests/common/mod.rs common",
                "kit/tests/unused/mod.rs ",
                "loose.rs ",
            ]
        );
    }

    #[test]
    fn reads_every_place_that_a_configuration_gives_a_module() {
        assert_eq!(
            modules(&[
                ("Cargo.toml", ""),
                (
                    "src/lib.rs",
                    "#[cfg_attr(unix, path = \"unix.rs\")]\n#[cfg_attr(windows, path = \"windows.rs\")]\nmod system;\n"
                ),
                ("src/unix.rs", ""),
                ("src/windows.rs", ""),
                ("src/system.rs", ""),
            ]),
            [
                "src/lib.rs ",
                "src/unix.rs system",
                "src/windows.rs system",
                "src/system.rs system",
            ]
        );
    }

    #[test]
    fn stops_at_a_file_that_names_itself() {
        assert_eq!(
            modules(&[
                ("Cargo.toml", ""),
                ("src/lib.rs", "#[path = \"lib.rs\"]\nmod again;\nmod a;\n"),
                ("src/a.rs", "#[path = \"a.rs\"]\nmod b;\n"),
            ]),
            ["src/lib.rs ", "src/a.rs a"]
        );
    }
}
