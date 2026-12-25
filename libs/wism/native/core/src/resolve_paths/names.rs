use std::collections::{HashMap, HashSet, VecDeque};

use crate::locate_modules::{RustSource, Tree};
use crate::read_rust::{Import, Name};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reached {
    pub node: usize,
    pub rest: Vec<String>,
    pub known: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Wanted {
    Holder,
    Item,
    Anything,
}

#[derive(Debug, PartialEq, Eq)]
enum Looked {
    Found(Vec<Reached>),
    Outside,
    Missing,
    Waiting,
}

enum Alias {
    Followed,
    Kept,
    Hidden,
}

#[derive(Default)]
struct Seen {
    found: Vec<Reached>,
    is_waiting: bool,
    is_outside: bool,
}

impl Seen {
    fn add(&mut self, looked: Looked) {
        match looked {
            Looked::Found(found) => self.found.extend(found),
            Looked::Outside => self.is_outside = true,
            Looked::Waiting => self.is_waiting = true,
            Looked::Missing => {}
        }
    }

    fn end(self) -> Looked {
        if !self.found.is_empty() {
            Looked::Found(self.found)
        } else if self.is_waiting {
            Looked::Waiting
        } else if self.is_outside {
            Looked::Outside
        } else {
            Looked::Missing
        }
    }
}

type Placed = (usize, usize);

pub struct Names<'a> {
    tree: &'a Tree<'a>,
    sources: &'a [RustSource],
    imports: HashMap<Placed, Vec<Reached>>,
}

impl<'a> Names<'a> {
    pub fn new(tree: &'a Tree<'a>, sources: &'a [RustSource]) -> Self {
        let mut names = Self {
            tree,
            sources,
            imports: HashMap::new(),
        };
        let mut waiting: Vec<Placed> = sources
            .iter()
            .enumerate()
            .flat_map(|(file, source)| {
                source
                    .read
                    .imports
                    .iter()
                    .enumerate()
                    .flat_map(move |(index, import)| {
                        tree.nodes_of(file, import.written.scope)
                            .iter()
                            .map(move |node| (*node, index))
                    })
            })
            .collect();
        loop {
            let before = waiting.len();
            waiting.retain(|placed| !names.settle(*placed));
            if waiting.len() == before {
                break;
            }
        }
        for placed in waiting {
            names.imports.insert(placed, Vec::new());
        }
        names
    }

    pub fn import(&self, node: usize, index: usize) -> &[Reached] {
        self.imports.get(&(node, index)).map_or(&[], Vec::as_slice)
    }

    pub fn path(&self, node: usize, path: &[String], may_end_in_module: bool) -> Vec<Reached> {
        let end = if may_end_in_module {
            Wanted::Anything
        } else {
            Wanted::Item
        };
        match self.follow(node, path, end, None) {
            Looked::Found(found) => found,
            Looked::Outside | Looked::Missing | Looked::Waiting => Vec::new(),
        }
    }

    fn settle(&mut self, placed: Placed) -> bool {
        let (node, index) = placed;
        let Some(import) = self.import_at(node, index) else {
            return true;
        };
        let found = match self.follow(node, &import.written.path, Wanted::Anything, Some(placed)) {
            Looked::Waiting => return false,
            Looked::Found(found) => found,
            Looked::Outside | Looked::Missing => Vec::new(),
        };
        self.imports.insert(placed, found);
        true
    }

    fn import_at(&self, node: usize, index: usize) -> Option<&'a Import> {
        let file = self.tree.file_of(node)?;
        self.sources[file].read.imports.get(index)
    }

    fn follow(&self, node: usize, path: &[String], end: Wanted, own: Option<Placed>) -> Looked {
        let (first, rest) = match path {
            [colon, first, rest @ ..] if colon.is_empty() => (first, rest),
            [first, rest @ ..] => (first, rest),
            [] => return Looked::Missing,
        };
        let is_outside = path[0].is_empty();
        let wanted = |rest: &[String]| {
            if rest.is_empty() { end } else { Wanted::Holder }
        };
        let module = self.tree.module_of(node);
        let start = match first.as_str() {
            name if is_outside => self.prelude(node, name),
            "crate" => Looked::Found(vec![at_module(self.tree.node(node).root)]),
            "self" => Looked::Found(vec![at_module(module)]),
            "super" => self.above(module),
            name => self.lexical(node, name, wanted(rest), own),
        };
        let Looked::Found(mut reached) = start else {
            return start;
        };
        for (index, name) in rest.iter().enumerate() {
            let mut next = Vec::new();
            for from in reached {
                match self.step(node, from, name, wanted(&rest[index + 1..]), own) {
                    Looked::Found(found) => next.extend(found),
                    Looked::Waiting => return Looked::Waiting,
                    Looked::Outside | Looked::Missing => {}
                }
            }
            reached = next;
        }
        if reached.is_empty() {
            Looked::Missing
        } else {
            Looked::Found(reached)
        }
    }

    fn above(&self, module: usize) -> Looked {
        let parent = self.tree.node(module).parent;
        parent.map_or(Looked::Outside, |parent| {
            Looked::Found(vec![at_module(self.tree.module_of(parent))])
        })
    }

    fn step(
        &self,
        from: usize,
        reached: Reached,
        name: &str,
        wanted: Wanted,
        own: Option<Placed>,
    ) -> Looked {
        let Reached { node, rest, known } = reached;
        if rest.is_empty() {
            match name {
                "self" => return Looked::Found(vec![Reached { node, rest, known }]),
                "super" => return self.above(node),
                _ => {}
            }
            match self.member(node, name, wanted, from, own) {
                Looked::Found(found) => {
                    return Looked::Found(
                        found
                            .into_iter()
                            .map(|found| Reached { known, ..found })
                            .collect(),
                    );
                }
                Looked::Waiting => return Looked::Waiting,
                Looked::Outside | Looked::Missing => {}
            }
        }
        let rest = rest.into_iter().chain([name.to_owned()]).collect();
        Looked::Found(vec![Reached { node, rest, known }])
    }

    fn lexical(&self, node: usize, name: &str, wanted: Wanted, own: Option<Placed>) -> Looked {
        let module = self.tree.module_of(node);
        let mut at = node;
        loop {
            let looked = self.member(at, name, wanted, node, own);
            if looked != Looked::Missing {
                return looked;
            }
            match self.tree.node(at).parent {
                Some(parent) if at != module => at = parent,
                _ => return self.prelude(node, name),
            }
        }
    }

    fn prelude(&self, node: usize, name: &str) -> Looked {
        let root = self.tree.node(node).root;
        let is_the_crate = self
            .tree
            .scope(root)
            .and_then(|scope| scope.names.get(name))
            .is_some_and(|meanings| meanings.contains(&Name::Root));
        if is_the_crate {
            Looked::Found(vec![Reached {
                known: node,
                ..at_module(root)
            }])
        } else {
            Looked::Missing
        }
    }

    fn member(
        &self,
        node: usize,
        name: &str,
        wanted: Wanted,
        from: usize,
        own: Option<Placed>,
    ) -> Looked {
        let looked = match self.direct(node, name, wanted, from, own) {
            Looked::Missing => self.through_globs(node, name, wanted, from, own),
            looked => looked,
        };
        match looked {
            Looked::Missing => self.modules(node, name, wanted, |_| true),
            looked => looked,
        }
    }

    fn modules(
        &self,
        node: usize,
        name: &str,
        wanted: Wanted,
        is_seen: impl Fn(usize) -> bool,
    ) -> Looked {
        let mut seen = Seen::default();
        if wanted != Wanted::Item {
            let children = self.tree.node(node).children.get(name);
            for child in children.into_iter().flatten().copied() {
                if is_seen(child) {
                    seen.found.push(Reached {
                        known: node,
                        ..at_module(child)
                    });
                }
            }
        }
        seen.end()
    }

    fn direct(
        &self,
        node: usize,
        name: &str,
        wanted: Wanted,
        from: usize,
        own: Option<Placed>,
    ) -> Looked {
        let is_inside = self.tree.is_inside(from, node);
        let modules = self.modules(node, name, wanted, |child| {
            is_inside || !self.tree.node(child).is_private
        });
        if modules != Looked::Missing {
            return modules;
        }
        let mut seen = Seen::default();
        let meanings = self
            .tree
            .scope(node)
            .and_then(|scope| scope.names.get(name));
        for meaning in meanings.into_iter().flatten() {
            seen.add(match meaning {
                Name::Import(index) => self.imported(node, *index, name, wanted, from, own),
                Name::Outside => Looked::Outside,
                Name::Root => Looked::Found(vec![at_module(self.tree.node(node).root)]),
                Name::Value if wanted == Wanted::Holder => Looked::Missing,
                Name::Type | Name::Value => Looked::Found(vec![item(node, name)]),
            });
        }
        seen.end()
    }

    fn imported(
        &self,
        node: usize,
        index: usize,
        name: &str,
        wanted: Wanted,
        from: usize,
        own: Option<Placed>,
    ) -> Looked {
        if own == Some((node, index)) {
            return Looked::Missing;
        }
        match self.alias(node, index, from) {
            Alias::Hidden => return Looked::Missing,
            Alias::Kept => return Looked::Found(vec![item(node, name)]),
            Alias::Followed => {}
        }
        let Some(reached) = self.imports.get(&(node, index)) else {
            return Looked::Waiting;
        };
        if reached.is_empty() {
            return Looked::Outside;
        }
        let found: Vec<Reached> = reached
            .iter()
            .filter(|reached| wanted != Wanted::Item || !reached.rest.is_empty())
            .map(|reached| Reached {
                known: reached.node,
                ..reached.clone()
            })
            .collect();
        if found.is_empty() {
            Looked::Missing
        } else {
            Looked::Found(found)
        }
    }

    fn alias(&self, node: usize, index: usize, from: usize) -> Alias {
        let is_public = self
            .import_at(node, index)
            .is_some_and(|import| import.public);
        if self.tree.file_of(node) == self.tree.file_of(from) {
            Alias::Followed
        } else if is_public {
            Alias::Kept
        } else if self.tree.is_inside(from, node) {
            Alias::Followed
        } else {
            Alias::Hidden
        }
    }

    fn through_globs(
        &self,
        node: usize,
        name: &str,
        wanted: Wanted,
        from: usize,
        own: Option<Placed>,
    ) -> Looked {
        let mut seen = Seen::default();
        let mut visited = HashSet::from([node]);
        let mut queue = VecDeque::from([(node, None)]);
        while let Some((at, entry)) = queue.pop_front() {
            let user = if at == node { from } else { node };
            let globs = self.tree.scope(at).map_or(&[][..], |scope| &scope.globs);
            for index in globs.iter().filter(|index| own != Some((at, **index))) {
                let alias = self.alias(at, *index, user);
                let reached = match (&alias, self.imports.get(&(at, *index))) {
                    (Alias::Hidden, _) => continue,
                    (_, None) => {
                        seen.is_waiting = true;
                        continue;
                    }
                    (_, Some(reached)) => reached,
                };
                let entry = entry.or_else(|| matches!(alias, Alias::Kept).then_some(at));
                let modules = reached.iter().filter(|reached| reached.rest.is_empty());
                for module in modules.map(|reached| reached.node) {
                    if !visited.insert(module) {
                        continue;
                    }
                    match (self.direct(module, name, wanted, at, own), entry) {
                        (Looked::Missing, _) => queue.push_back((module, entry)),
                        (Looked::Found(_), Some(entry)) => seen.found.push(item(entry, name)),
                        (looked, _) => seen.add(looked),
                    }
                }
            }
        }
        seen.end()
    }
}

const fn at_module(node: usize) -> Reached {
    Reached {
        node,
        rest: Vec::new(),
        known: node,
    }
}

fn item(node: usize, name: &str) -> Reached {
    Reached {
        node,
        rest: vec![name.to_owned()],
        known: node,
    }
}
