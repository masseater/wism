use std::collections::HashMap;

use crate::import::FileModule;
use crate::read_rust::{ChildFile, RustFile, Scope, ScopeKind};
use crate::text::{ancestors, join, normalize, parent};

use super::manifest::Package;

#[derive(Debug)]
pub struct RustSource {
    pub path: String,
    pub read: RustFile,
}

type Place = (usize, usize);

#[derive(Debug)]
pub struct Node {
    pub parent: Option<usize>,
    pub root: usize,
    pub path: Vec<String>,
    pub children: HashMap<String, Vec<usize>>,
    pub is_private: bool,
    place: Option<Place>,
    is_block: bool,
    dir: String,
    attribute_dir: String,
}

struct Seat {
    parent: Option<usize>,
    name: Option<String>,
    is_listed: bool,
    place: Option<Place>,
    dir: String,
    attribute_dir: String,
}

struct Found {
    file: usize,
    dir: String,
}

pub struct Tree<'a> {
    sources: &'a [RustSource],
    files: HashMap<&'a str, usize>,
    nodes: Vec<Node>,
    seats: HashMap<Place, Vec<usize>>,
}

impl<'a> Tree<'a> {
    pub fn new(sources: &'a [RustSource], packages: &[Package]) -> Self {
        let mut tree = Self {
            sources,
            files: sources
                .iter()
                .enumerate()
                .map(|(index, source)| (source.path.as_str(), index))
                .collect(),
            nodes: Vec::new(),
            seats: HashMap::new(),
        };
        let dirs: HashMap<&str, usize> = packages
            .iter()
            .enumerate()
            .map(|(index, package)| (package.dir(), index))
            .collect();
        let owners: Vec<Option<usize>> = sources
            .iter()
            .map(|source| ancestors(&source.path).find_map(|dir| dirs.get(dir).copied()))
            .collect();
        let mut trunks: Vec<Option<usize>> = packages
            .iter()
            .enumerate()
            .map(|(index, package)| tree.plant_roots(package, index, &owners))
            .collect();
        tree.plant_rest(packages, &owners, &mut trunks);
        tree
    }

    pub fn modules(&self) -> Vec<FileModule> {
        self.sources
            .iter()
            .enumerate()
            .filter_map(|(file, source)| {
                let node = *self.nodes_of(file, 0).first()?;
                Some(FileModule {
                    file: source.path.clone(),
                    path: self.nodes[node].path.clone(),
                })
            })
            .collect()
    }

    pub fn node(&self, node: usize) -> &Node {
        &self.nodes[node]
    }

    pub fn scope(&self, node: usize) -> Option<&'a Scope> {
        let (file, scope) = self.nodes[node].place?;
        Some(&self.sources[file].read.scopes[scope])
    }

    pub fn nodes_of(&self, file: usize, scope: usize) -> &[usize] {
        self.seats.get(&(file, scope)).map_or(&[], Vec::as_slice)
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

    fn plant_roots(
        &mut self,
        package: &Package,
        index: usize,
        owners: &[Option<usize>],
    ) -> Option<usize> {
        let sources = self.sources;
        let own: Vec<&str> = sources
            .iter()
            .zip(owners)
            .filter(|(_, owner)| **owner == Some(index))
            .map(|(source, _)| source.path.as_str())
            .collect();
        let mut trunk = None;
        for root in package.roots(&own) {
            let Some(&file) = self.files.get(root.as_str()) else {
                continue;
            };
            if !self.nodes_of(file, 0).is_empty() {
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
        let mut order: Vec<usize> = (0..sources.len()).collect();
        order.sort_by_key(|file| {
            let path = sources[*file].path.as_str();
            (path.matches('/').count(), path)
        });
        for file in order {
            if !self.nodes_of(file, 0).is_empty() {
                continue;
            }
            let names = owners[file].and_then(|owner| {
                let names = packages[owner].module_of(&sources[file].path)?;
                Some((owner, names))
            });
            if let Some((owner, names)) = names {
                let trunk = *trunks[owner].get_or_insert_with(|| self.empty(None, None));
                self.plant_by_path(file, trunk, &names);
            } else {
                self.plant_root(file);
            }
        }
    }

    fn plant_root(&mut self, file: usize) -> usize {
        let dir = parent(&self.sources[file].path).to_owned();
        self.plant(file, None, None, true, dir, &mut Vec::new())
    }

    fn plant_by_path(&mut self, file: usize, trunk: usize, names: &[String]) {
        let Some((name, above)) = names.split_last() else {
            self.plant_root(file);
            return;
        };
        let holder = above.iter().fold(trunk, |node, name| {
            let known = self.nodes[node]
                .children
                .get(name)
                .and_then(|children| children.first().copied());
            known.unwrap_or_else(|| self.empty(Some(node), Some(name)))
        });
        let path = self.sources[file].path.as_str();
        let dir = if path.ends_with("/mod.rs") {
            parent(path).to_owned()
        } else {
            join(parent(path), name)
        };
        let is_listed = !self.nodes[holder].children.contains_key(name);
        self.plant(
            file,
            Some(holder),
            Some(name),
            is_listed,
            dir,
            &mut Vec::new(),
        );
    }

    fn empty(&mut self, parent: Option<usize>, name: Option<&String>) -> usize {
        self.add(Seat {
            parent,
            name: name.cloned(),
            is_listed: true,
            place: None,
            dir: String::new(),
            attribute_dir: String::new(),
        })
    }

    fn add(&mut self, seat: Seat) -> usize {
        let index = self.nodes.len();
        let mut path = seat
            .parent
            .map_or_else(Vec::new, |parent| self.nodes[parent].path.clone());
        path.extend(seat.name.clone());
        if let (Some(parent), Some(name), true) = (seat.parent, &seat.name, seat.is_listed) {
            self.nodes[parent]
                .children
                .entry(name.clone())
                .or_default()
                .push(index);
        }
        self.nodes.push(Node {
            parent: seat.parent,
            root: seat.parent.map_or(index, |parent| self.nodes[parent].root),
            path,
            children: HashMap::new(),
            is_private: false,
            place: seat.place,
            is_block: seat.parent.is_some() && seat.name.is_none(),
            dir: seat.dir,
            attribute_dir: seat.attribute_dir,
        });
        if let Some(place) = seat.place {
            self.seats.entry(place).or_default().push(index);
        }
        index
    }

    fn plant(
        &mut self,
        file: usize,
        holder: Option<usize>,
        name: Option<&String>,
        is_listed: bool,
        dir: String,
        above: &mut Vec<usize>,
    ) -> usize {
        let sources = self.sources;
        let source = &sources[file];
        let first = self.add(Seat {
            parent: holder,
            name: name.cloned(),
            is_listed,
            place: Some((file, 0)),
            dir,
            attribute_dir: parent(&source.path).to_owned(),
        });
        for (index, scope) in source.read.scopes.iter().enumerate().skip(1) {
            let outer = first + scope.parent;
            let Node {
                dir, attribute_dir, ..
            } = &self.nodes[outer];
            let (name, dir, attribute_dir) = match &scope.kind {
                ScopeKind::Inline { name, place, .. } => {
                    let own = place
                        .as_ref()
                        .map_or_else(|| join(dir, name), |place| join(attribute_dir, place));
                    (Some(name.clone()), own.clone(), own)
                }
                ScopeKind::File | ScopeKind::Block => (None, dir.clone(), attribute_dir.clone()),
            };
            let node = self.add(Seat {
                parent: Some(outer),
                name,
                is_listed: true,
                place: Some((file, index)),
                dir,
                attribute_dir,
            });
            self.nodes[node].is_private = matches!(
                &scope.kind,
                ScopeKind::Inline {
                    is_private: true,
                    ..
                }
            );
        }
        above.push(file);
        for (index, scope) in source.read.scopes.iter().enumerate() {
            let holder = first + index;
            for child in &scope.files {
                for found in self.files_of(holder, child) {
                    if !above.contains(&found.file) {
                        let name = Some(&child.name);
                        let node =
                            self.plant(found.file, Some(holder), name, true, found.dir, above);
                        self.nodes[node].is_private = child.is_private;
                    }
                }
            }
        }
        above.pop();
        first
    }

    fn files_of(&self, holder: usize, child: &ChildFile) -> Vec<Found> {
        let Node {
            dir, attribute_dir, ..
        } = &self.nodes[holder];
        let placed = child.places.iter().filter_map(|place| {
            let path = normalize(&join(attribute_dir, place))?;
            Some(Found {
                file: *self.files.get(path.as_str())?,
                dir: parent(&path).to_owned(),
            })
        });
        let by_name = || {
            let dir = join(dir, &child.name);
            [format!("{dir}.rs"), format!("{dir}/mod.rs")]
                .iter()
                .find_map(|path| self.files.get(path.as_str()).copied())
                .map(|file| Found { file, dir })
        };
        placed
            .chain((!child.is_placed).then(by_name).flatten())
            .collect()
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
            .map(|module| format!("{} {}", module.file, module.path.join("::")))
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
