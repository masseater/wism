use std::collections::{HashSet, VecDeque};

use crate::locate_modules::{RustSource, Tree};
use crate::read_rust::{Meaning, Mention, RustFile, Written, plain};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reached<'t> {
    pub node: usize,
    pub rest: Vec<&'t str>,
    pub known: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Wanted {
    Holder,
    Item,
    Anything,
}

#[derive(Debug, PartialEq, Eq)]
enum Looked<'t> {
    Found(Vec<Reached<'t>>),
    Outside,
    Missing,
    Waiting,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Alias {
    Followed,
    Kept,
    Hidden,
}

type Placed = (usize, usize);

#[derive(Clone, Copy)]
struct Sought<'t> {
    name: &'t str,
    wanted: Wanted,
    from: usize,
    own: Option<Placed>,
}

#[derive(Default)]
struct Seen<'t> {
    found: Vec<Reached<'t>>,
    is_waiting: bool,
    is_outside: bool,
}

impl<'t> Seen<'t> {
    fn add(&mut self, looked: Looked<'t>) {
        match looked {
            Looked::Found(found) => self.found.extend(found),
            Looked::Outside => self.is_outside = true,
            Looked::Waiting => self.is_waiting = true,
            Looked::Missing => {}
        }
    }

    fn end(self) -> Looked<'t> {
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

impl Looked<'_> {
    fn or_missing(self, other: impl FnOnce() -> Self) -> Self {
        if self == Self::Missing { other() } else { self }
    }
}

pub struct Names<'t> {
    tree: &'t Tree<'t>,
    starts: Vec<usize>,
    imports: Vec<Option<Vec<Reached<'t>>>>,
}

impl<'t> Names<'t> {
    pub fn new(tree: &'t Tree<'t>, sources: &'t [RustSource<'t>]) -> Self {
        let mut names = Self {
            tree,
            starts: Vec::with_capacity(tree.len()),
            imports: Vec::new(),
        };
        for node in 0..tree.len() {
            let start = match tree.place(node) {
                Some((_, scope)) if scope > 0 => names.starts[node - scope],
                Some((read, _)) => {
                    let start = names.imports.len();
                    names.imports.resize(start + read.imports.len(), None);
                    start
                }
                None => names.imports.len(),
            };
            names.starts.push(start);
        }
        let mut waiting: Vec<(Placed, &RustFile<'t>, &Written)> = sources
            .iter()
            .enumerate()
            .flat_map(|(file, source)| {
                let read = &source.read;
                let imports = read.imports.iter().enumerate();
                imports.flat_map(move |(index, import)| {
                    let written = &import.written;
                    tree.nodes_of(file, written)
                        .map(move |node| ((node, index), read, written))
                })
            })
            .collect();
        loop {
            let before = waiting.len();
            waiting.retain(|(placed, read, written)| !names.settle(*placed, read, written));
            if waiting.len() == before {
                break;
            }
        }
        for (placed, _, _) in waiting {
            let slot = names.slot(placed);
            names.imports[slot] = Some(Vec::new());
        }
        names
    }

    fn slot(&self, (node, index): Placed) -> usize {
        self.starts[node] + index
    }

    pub fn import(&self, node: usize, index: usize) -> &[Reached<'t>] {
        self.settled((node, index)).unwrap_or(&[])
    }

    fn settled(&self, placed: Placed) -> Option<&[Reached<'t>]> {
        self.imports[self.slot(placed)].as_deref()
    }

    pub fn path(&self, node: usize, read: &RustFile<'t>, mention: &Mention) -> Vec<Reached<'t>> {
        let end = if mention.may_end_in_module {
            Wanted::Anything
        } else {
            Wanted::Item
        };
        match self.follow(node, read, &mention.written, end, None) {
            Looked::Found(found) => found,
            Looked::Outside | Looked::Missing | Looked::Waiting => Vec::new(),
        }
    }

    fn settle(&mut self, placed: Placed, read: &RustFile<'t>, written: &Written) -> bool {
        let found = match self.follow(placed.0, read, written, Wanted::Anything, Some(placed)) {
            Looked::Waiting => return false,
            Looked::Found(found) => found,
            Looked::Outside | Looked::Missing => Vec::new(),
        };
        let slot = self.slot(placed);
        self.imports[slot] = Some(found);
        true
    }

    fn follow(
        &self,
        node: usize,
        read: &RustFile<'t>,
        written: &Written,
        end: Wanted,
        own: Option<Placed>,
    ) -> Looked<'t> {
        let Some((first, rest)) = read.segments(written).split_first() else {
            return Looked::Missing;
        };
        let sought = |name: &'t str, left: usize| Sought {
            name: plain(name),
            wanted: if left == 0 { end } else { Wanted::Holder },
            from: node,
            own,
        };
        let start = match *first {
            name if written.is_rooted => self.prelude(node, plain(name)),
            "crate" => Looked::Found(vec![at_module(self.tree.node(node).root)]),
            "self" => Looked::Found(vec![at_module(self.tree.module_of(node))]),
            "super" => self.above(self.tree.module_of(node)),
            name => self.lexical(node, sought(name, rest.len())),
        };
        let Looked::Found(mut reached) = start else {
            return start;
        };
        for (index, name) in rest.iter().enumerate() {
            let sought = sought(name, rest.len() - index - 1);
            let mut next = Vec::with_capacity(reached.len());
            for from in reached {
                match self.step(from, sought) {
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

    fn above(&self, module: usize) -> Looked<'t> {
        let parent = self.tree.node(module).parent;
        parent.map_or(Looked::Outside, |parent| {
            Looked::Found(vec![at_module(self.tree.module_of(parent))])
        })
    }

    fn step(&self, reached: Reached<'t>, sought: Sought<'t>) -> Looked<'t> {
        let Reached { node, rest, known } = reached;
        if rest.is_empty() {
            match sought.name {
                "self" => return Looked::Found(vec![Reached { node, rest, known }]),
                "super" => return self.above(node),
                _ => {}
            }
            match self.member(node, sought) {
                Looked::Found(mut found) => {
                    for one in &mut found {
                        one.known = known;
                    }
                    return Looked::Found(found);
                }
                Looked::Waiting => return Looked::Waiting,
                Looked::Outside | Looked::Missing => {}
            }
        }
        let mut rest = rest;
        rest.push(sought.name);
        Looked::Found(vec![Reached { node, rest, known }])
    }

    fn lexical(&self, node: usize, sought: Sought<'t>) -> Looked<'t> {
        let module = self.tree.module_of(node);
        let mut at = node;
        loop {
            let looked = self.member(at, sought);
            if looked != Looked::Missing {
                return looked;
            }
            match self.tree.node(at).parent {
                Some(parent) if at != module => at = parent,
                _ => return self.prelude(node, sought.name),
            }
        }
    }

    fn prelude(&self, node: usize, name: &str) -> Looked<'t> {
        let root = self.tree.node(node).root;
        let is_the_crate = self
            .tree
            .meanings(root, name)
            .any(|meaning| meaning == Meaning::Root);
        if is_the_crate {
            Looked::Found(vec![Reached {
                known: node,
                ..at_module(root)
            }])
        } else {
            Looked::Missing
        }
    }

    fn member(&self, node: usize, sought: Sought<'t>) -> Looked<'t> {
        self.direct(node, sought)
            .or_missing(|| self.through_globs(node, sought))
            .or_missing(|| self.modules(node, sought, |_| true))
    }

    fn modules(
        &self,
        node: usize,
        sought: Sought<'t>,
        is_seen: impl Fn(usize) -> bool,
    ) -> Looked<'t> {
        if sought.wanted == Wanted::Item {
            return Looked::Missing;
        }
        let children = self.tree.node(node).children.get(sought.name);
        let found: Vec<Reached<'t>> = children
            .into_iter()
            .flatten()
            .filter(|child| is_seen(**child))
            .map(|child| Reached {
                known: node,
                ..at_module(*child)
            })
            .collect();
        if found.is_empty() {
            Looked::Missing
        } else {
            Looked::Found(found)
        }
    }

    fn direct(&self, node: usize, sought: Sought<'t>) -> Looked<'t> {
        let is_shown = |child: usize| {
            !self.tree.node(child).is_private || self.tree.is_inside(sought.from, node)
        };
        self.modules(node, sought, is_shown).or_missing(|| {
            let mut seen = Seen::default();
            for meaning in self.tree.meanings(node, sought.name) {
                seen.add(match meaning {
                    Meaning::Import(index) => self.imported(node, index, sought),
                    Meaning::Outside => Looked::Outside,
                    Meaning::Root => {
                        Looked::Found(vec![at_module(self.tree.node(node).root)])
                    }
                    Meaning::Value if sought.wanted == Wanted::Holder => Looked::Missing,
                    Meaning::Type | Meaning::Value => {
                        Looked::Found(vec![item(node, sought.name)])
                    }
                });
            }
            seen.end()
        })
    }

    fn imported(&self, node: usize, index: usize, sought: Sought<'t>) -> Looked<'t> {
        if sought.own == Some((node, index)) {
            return Looked::Missing;
        }
        match self.alias(node, index, sought.from) {
            Alias::Hidden => return Looked::Missing,
            Alias::Kept => return Looked::Found(vec![item(node, sought.name)]),
            Alias::Followed => {}
        }
        let Some(reached) = self.settled((node, index)) else {
            return Looked::Waiting;
        };
        if reached.is_empty() {
            return Looked::Outside;
        }
        let found: Vec<Reached<'t>> = reached
            .iter()
            .filter(|reached| sought.wanted != Wanted::Item || !reached.rest.is_empty())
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
            .tree
            .import(node, index)
            .is_some_and(|import| import.is_public);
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

    fn through_globs(&self, node: usize, sought: Sought<'t>) -> Looked<'t> {
        if self.tree.globs(node).next().is_none() {
            return Looked::Missing;
        }
        let mut seen = Seen::default();
        let mut visited = HashSet::from([node]);
        let mut queue = VecDeque::from([(node, None)]);
        while let Some((at, entry)) = queue.pop_front() {
            let user = if at == node { sought.from } else { node };
            let globs = self.tree.globs(at).map(|index| (at, index));
            for placed in globs.filter(|placed| sought.own != Some(*placed)) {
                let alias = self.alias(at, placed.1, user);
                if alias == Alias::Hidden {
                    continue;
                }
                let Some(reached) = self.settled(placed) else {
                    seen.is_waiting = true;
                    continue;
                };
                let entry = entry.or_else(|| (alias == Alias::Kept).then_some(at));
                let modules = reached.iter().filter(|reached| reached.rest.is_empty());
                for module in modules.map(|reached| reached.node) {
                    if !visited.insert(module) {
                        continue;
                    }
                    let inner = Sought { from: at, ..sought };
                    match (self.direct(module, inner), entry) {
                        (Looked::Missing, _) => queue.push_back((module, entry)),
                        (Looked::Found(_), Some(entry)) => {
                            seen.found.push(item(entry, sought.name));
                        }
                        (looked, _) => seen.add(looked),
                    }
                }
            }
        }
        seen.end()
    }
}

const fn at_module<'t>(node: usize) -> Reached<'t> {
    Reached {
        node,
        rest: Vec::new(),
        known: node,
    }
}

fn item(node: usize, name: &str) -> Reached<'_> {
    Reached {
        node,
        rest: vec![name],
        known: node,
    }
}
