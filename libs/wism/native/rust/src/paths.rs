use std::collections::{HashSet, VecDeque};

use rayon::prelude::*;
use wism_graph::{Edge, Target};

use crate::modules::{Access, CodeFile, ImportSite, ModuleNode, Modules};
use crate::syntax::{End, ImportId, Lead, Meaning, Mention, RustFile, Written};

#[derive(Debug, Clone, PartialEq, Eq)]
struct Destination<'t> {
    node: ModuleNode,
    rest: Vec<&'t str>,
    entered: ModuleNode,
}

impl<'t> Destination<'t> {
    const fn module(node: ModuleNode) -> Self {
        Self {
            node,
            rest: Vec::new(),
            entered: node,
        }
    }

    fn item(node: ModuleNode, name: &'t str) -> Self {
        Self {
            node,
            rest: vec![name],
            entered: node,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Wanted {
    Holder,
    Item,
    Anything,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Looked<'t> {
    Found(Vec<Destination<'t>>),
    Waiting,
    Outside,
    Missing,
}

impl<'t> Looked<'t> {
    fn one(destination: Destination<'t>) -> Self {
        Self::Found(vec![destination])
    }

    fn of(found: Vec<Destination<'t>>) -> Self {
        if found.is_empty() {
            Self::Missing
        } else {
            Self::Found(found)
        }
    }

    fn or_missing(self, other: impl FnOnce() -> Self) -> Self {
        if self == Self::Missing { other() } else { self }
    }

    fn and(self, other: Self) -> Self {
        match (self, other) {
            (Self::Found(mut all), Self::Found(more)) => {
                all.extend(more);
                Self::Found(all)
            }
            (Self::Found(all), _) | (_, Self::Found(all)) => Self::Found(all),
            (Self::Waiting, _) | (_, Self::Waiting) => Self::Waiting,
            (Self::Outside, _) | (_, Self::Outside) => Self::Outside,
            (Self::Missing, Self::Missing) => Self::Missing,
        }
    }

    fn into_found(self) -> Vec<Destination<'t>> {
        match self {
            Self::Found(found) => found,
            Self::Waiting | Self::Outside | Self::Missing => Vec::new(),
        }
    }
}

#[derive(Clone, Copy)]
struct Sought<'t> {
    name: &'t str,
    wanted: Wanted,
    from: ModuleNode,
    own: Option<ImportSite>,
}

struct Names<'t> {
    modules: &'t Modules<'t>,
    settled: Vec<Looked<'t>>,
}

impl<'t> Names<'t> {
    fn new(modules: &'t Modules<'t>, files: &'t [CodeFile<'t>]) -> Self {
        let mut names = Self {
            modules,
            settled: vec![Looked::Waiting; modules.slots()],
        };
        let mut waiting: Vec<(ImportSite, &RustFile<'t>, &Written)> = files
            .iter()
            .enumerate()
            .flat_map(|(file, CodeFile { code, .. })| {
                code.imports().flat_map(move |(id, import)| {
                    let sites = modules.sites(file, id);
                    sites.map(move |site| (site, code, &import.written))
                })
            })
            .collect();
        loop {
            let before = waiting.len();
            waiting.retain(|(site, code, written)| {
                let looked = names.follow(site.node, code, written, Wanted::Anything, Some(*site));
                let is_waiting = looked == Looked::Waiting;
                if !is_waiting {
                    names.settle(*site, looked.or_missing(|| Looked::Outside));
                }
                is_waiting
            });
            if waiting.len() == before {
                break;
            }
        }
        for (site, _, _) in waiting {
            names.settle(site, Looked::Outside);
        }
        names
    }

    fn settle(&mut self, site: ImportSite, looked: Looked<'t>) {
        if let Some(slot) = self.modules.slot(site) {
            self.settled[slot] = looked;
        }
    }

    fn settled(&self, site: ImportSite) -> &Looked<'t> {
        let slot = self.modules.slot(site);
        slot.map_or(&Looked::Outside, |slot| &self.settled[slot])
    }

    fn import(&self, site: ImportSite) -> &[Destination<'t>] {
        match self.settled(site) {
            Looked::Found(found) => found,
            Looked::Waiting | Looked::Outside | Looked::Missing => &[],
        }
    }

    fn mention(
        &self,
        node: ModuleNode,
        code: &RustFile<'t>,
        mention: &Mention,
    ) -> impl Iterator<Item = Destination<'t>> + use<'t> {
        let wanted = match mention.end {
            End::Item => Wanted::Item,
            End::Anything => Wanted::Anything,
        };
        let is_rooted = mention.written.lead != Lead::Name;
        let looked = self.follow(node, code, &mention.written, wanted, None);
        let found = looked.into_found().into_iter();
        found.filter(move |reached| is_rooted || reached.node != reached.entered)
    }

    fn follow(
        &self,
        node: ModuleNode,
        code: &RustFile<'t>,
        written: &Written,
        end: Wanted,
        own: Option<ImportSite>,
    ) -> Looked<'t> {
        let mut names = code.names(written);
        let sought = |name: &'t str, left: usize| Sought {
            name,
            wanted: if left == 0 { end } else { Wanted::Holder },
            from: node,
            own,
        };
        let start = match written.lead {
            Lead::Global => names
                .next()
                .map_or(Looked::Missing, |name| self.prelude(node, name)),
            Lead::Crate => Looked::one(Destination::module(self.modules.root(node))),
            Lead::Own => Looked::one(Destination::module(self.modules.module(node))),
            Lead::Super => self.above(self.modules.module(node)),
            Lead::Name => names.next().map_or(Looked::Missing, |name| {
                self.lexical(node, sought(name, names.len()))
            }),
        };
        let Looked::Found(mut reached) = start else {
            return start;
        };
        while let Some(name) = names.next() {
            let sought = sought(name, names.len());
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
        Looked::of(reached)
    }

    fn above(&self, module: ModuleNode) -> Looked<'t> {
        let parent = self.modules.parent(module);
        parent.map_or(Looked::Outside, |parent| {
            Looked::one(Destination::module(self.modules.module(parent)))
        })
    }

    fn step(&self, reached: Destination<'t>, sought: Sought<'t>) -> Looked<'t> {
        let Destination {
            node,
            mut rest,
            entered,
        } = reached;
        if rest.is_empty() {
            let looked = match sought.name {
                "self" => Looked::one(Destination {
                    node,
                    rest: Vec::new(),
                    entered,
                }),
                "super" => return self.above(node),
                _ => self.member(node, sought),
            };
            match looked {
                Looked::Found(mut found) => {
                    for one in &mut found {
                        one.entered = entered;
                    }
                    return Looked::Found(found);
                }
                Looked::Waiting => return Looked::Waiting,
                Looked::Outside | Looked::Missing => {}
            }
        }
        rest.push(sought.name);
        Looked::one(Destination {
            node,
            rest,
            entered,
        })
    }

    fn lexical(&self, node: ModuleNode, sought: Sought<'t>) -> Looked<'t> {
        let module = self.modules.module(node);
        let mut at = node;
        loop {
            let looked = self.member(at, sought);
            if looked != Looked::Missing {
                return looked;
            }
            match self.modules.parent(at) {
                Some(parent) if at != module => at = parent,
                _ => return self.prelude(node, sought.name),
            }
        }
    }

    fn prelude(&self, node: ModuleNode, name: &str) -> Looked<'t> {
        let root = self.modules.root(node);
        let mut meanings = self.modules.meanings(root, name);
        if meanings.any(|meaning| meaning == Meaning::Root) {
            Looked::one(Destination {
                entered: node,
                ..Destination::module(root)
            })
        } else {
            Looked::Missing
        }
    }

    fn member(&self, node: ModuleNode, sought: Sought<'t>) -> Looked<'t> {
        self.direct(node, sought)
            .or_missing(|| self.through_globs(node, sought))
            .or_missing(|| self.child(node, sought, |_| true))
    }

    fn child(
        &self,
        node: ModuleNode,
        sought: Sought<'t>,
        is_seen: impl Fn(ModuleNode) -> bool,
    ) -> Looked<'t> {
        if sought.wanted == Wanted::Item {
            return Looked::Missing;
        }
        let children = self.modules.children(node, sought.name).iter();
        Looked::of(
            children
                .filter(|child| is_seen(**child))
                .map(|child| Destination {
                    entered: node,
                    ..Destination::module(*child)
                })
                .collect(),
        )
    }

    fn direct(&self, node: ModuleNode, sought: Sought<'t>) -> Looked<'t> {
        let is_shown = |child: ModuleNode| {
            !self.modules.is_private(child) || self.modules.is_inside(sought.from, node)
        };
        self.child(node, sought, is_shown).or_missing(|| {
            let meanings = self.modules.meanings(node, sought.name);
            meanings
                .map(|meaning| match meaning {
                    Meaning::Import(site) => self.imported(site, sought),
                    Meaning::Outside => Looked::Outside,
                    Meaning::Root => Looked::one(Destination::module(self.modules.root(node))),
                    Meaning::Value if sought.wanted == Wanted::Holder => Looked::Missing,
                    Meaning::Type | Meaning::Value => {
                        Looked::one(Destination::item(node, sought.name))
                    }
                })
                .fold(Looked::Missing, Looked::and)
        })
    }

    fn imported(&self, site: ImportSite, sought: Sought<'t>) -> Looked<'t> {
        if sought.own == Some(site) {
            return Looked::Missing;
        }
        match self.modules.access(site, sought.from) {
            Access::Hidden => return Looked::Missing,
            Access::Kept => return Looked::one(Destination::item(site.node, sought.name)),
            Access::Followed => {}
        }
        match self.settled(site) {
            Looked::Found(found) => Looked::of(
                found
                    .iter()
                    .filter(|reached| sought.wanted != Wanted::Item || !reached.rest.is_empty())
                    .map(|reached| Destination {
                        entered: reached.node,
                        ..reached.clone()
                    })
                    .collect(),
            ),
            Looked::Waiting => Looked::Waiting,
            Looked::Outside | Looked::Missing => Looked::Outside,
        }
    }

    fn through_globs(&self, node: ModuleNode, sought: Sought<'t>) -> Looked<'t> {
        if self.modules.globs(node).next().is_none() {
            return Looked::Missing;
        }
        let mut all = Looked::Missing;
        let mut visited = HashSet::from([node]);
        let mut queue = VecDeque::from([(node, None)]);
        while let Some((at, entry)) = queue.pop_front() {
            let user = if at == node { sought.from } else { node };
            let globs = self.modules.globs(at);
            for site in globs.filter(|site| sought.own != Some(*site)) {
                let access = self.modules.access(site, user);
                if access == Access::Hidden {
                    continue;
                }
                let found = match self.settled(site) {
                    Looked::Found(found) => found,
                    Looked::Waiting => {
                        all = all.and(Looked::Waiting);
                        continue;
                    }
                    Looked::Outside | Looked::Missing => continue,
                };
                let entry = entry.or_else(|| (access == Access::Kept).then_some(at));
                let modules = found.iter().filter(|reached| reached.rest.is_empty());
                for module in modules.map(|reached| reached.node) {
                    if !visited.insert(module) {
                        continue;
                    }
                    let inner = Sought { from: at, ..sought };
                    match (self.direct(module, inner), entry) {
                        (Looked::Missing, _) => queue.push_back((module, entry)),
                        (Looked::Found(_), Some(entry)) => {
                            let item = Destination::item(entry, sought.name);
                            all = all.and(Looked::one(item));
                        }
                        (looked, _) => all = all.and(looked),
                    }
                }
            }
        }
        all
    }
}

struct Found<'t> {
    written: &'t Written,
    targets: Vec<Target>,
    wildcard: bool,
}

struct Reader<'t> {
    modules: &'t Modules<'t>,
    names: Names<'t>,
}

impl<'t> Reader<'t> {
    fn targets<'r>(&self, reached: impl Iterator<Item = &'r Destination<'t>>) -> Vec<Target>
    where
        't: 'r,
    {
        let mut targets = Vec::new();
        for Destination { node, rest, .. } in reached {
            let target = Target::Module {
                path: self.modules.path_of(*node, rest),
                file: self.modules.file(*node).map(|file| file.source.file()),
            };
            if !targets.contains(&target) {
                targets.push(target);
            }
        }
        targets
    }

    fn imports(&self, file: usize, code: &'t RustFile<'t>) -> impl Iterator<Item = Found<'t>> {
        code.imports().map(move |(id, import): (ImportId, _)| {
            let sites = self.modules.sites(file, id);
            Found {
                written: &import.written,
                targets: self.targets(sites.flat_map(|site| self.names.import(site))),
                wildcard: import.is_glob && import.is_public,
            }
        })
    }

    fn mentions(&self, file: usize, code: &'t RustFile<'t>) -> impl Iterator<Item = Found<'t>> {
        code.mentions().iter().map(move |mention| {
            let nodes = self.modules.nodes_of(file, mention.written.scope);
            let reached: Vec<Destination<'t>> = nodes
                .flat_map(|node| self.names.mention(node, code, mention))
                .collect();
            Found {
                written: &mention.written,
                targets: self.targets(reached.iter()),
                wildcard: false,
            }
        })
    }

    fn edges(&self, file: usize, read: &'t CodeFile<'t>) -> Vec<Edge> {
        let CodeFile { source, code } = read;
        let imports = self.imports(file, code);
        let mut found: Vec<Found<'t>> = imports.chain(self.mentions(file, code)).collect();
        found.sort_by_key(|found| found.written.offset);
        let positions = source.positions();
        let mut edges = Vec::new();
        for Found {
            written,
            targets,
            wildcard,
        } in found
        {
            edges.extend(targets.into_iter().map(|target| Edge {
                from: source.file(),
                specifier: code.specifier(written),
                target,
                at: positions.at(written.offset),
                wildcard,
            }));
        }
        edges
    }
}

pub fn edges<'t>(modules: &'t Modules<'t>, files: &'t [CodeFile<'t>]) -> Vec<Edge> {
    let reader = Reader {
        modules,
        names: Names::new(modules, files),
    };
    files
        .par_iter()
        .enumerate()
        .flat_map_iter(|(file, read)| reader.edges(file, read))
        .collect()
}
