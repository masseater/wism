use std::collections::{HashMap, HashSet, VecDeque};

use crate::modules::{Access, CodeFile, ImportSite, ModuleNode, Modules};
use crate::syntax::{End, Lead, Meaning, Mention, RustFile, Written};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Destination<'t> {
    pub node: ModuleNode,
    pub rest: Vec<&'t str>,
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

    fn below(mut self, name: &'t str) -> Self {
        self.rest.push(name);
        self
    }

    pub fn leaves(&self) -> bool {
        self.node != self.entered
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

#[derive(Clone)]
struct Opened<'t> {
    module: ModuleNode,
    entrance: Option<Destination<'t>>,
}

pub struct Names<'t> {
    modules: &'t Modules<'t>,
    settled: Vec<Looked<'t>>,
    opened: Vec<Option<Vec<Opened<'t>>>>,
}

impl<'t> Names<'t> {
    pub fn new(modules: &'t Modules<'t>, files: &'t [CodeFile<'t>]) -> Self {
        let mut names = Self {
            modules,
            settled: vec![Looked::Waiting; modules.slots()],
            opened: vec![None; modules.slots()],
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
        let mut globs: Vec<ImportSite> = waiting
            .iter()
            .filter(|(site, _, _)| modules.is_glob(*site))
            .map(|(site, _, _)| *site)
            .collect();
        loop {
            let before = waiting.len() + globs.len();
            waiting.retain(|(site, code, written)| {
                let looked = names.follow(site.node, code, written, Wanted::Anything, Some(*site));
                let is_waiting = looked == Looked::Waiting;
                if !is_waiting {
                    names.settle(*site, looked.or_missing(|| Looked::Outside));
                }
                is_waiting
            });
            globs.retain(|site| !names.open(*site));
            if waiting.len() + globs.len() == before {
                break;
            }
        }
        for (site, _, _) in waiting {
            names.settle(site, Looked::Outside);
        }
        for site in globs {
            names.show(site, Vec::new());
        }
        names
    }

    fn open(&mut self, site: ImportSite) -> bool {
        let found = match self.settled(site) {
            Looked::Waiting => return false,
            Looked::Found(found) => found.as_slice(),
            Looked::Outside | Looked::Missing => &[],
        };
        let opened: Option<Vec<Vec<Opened<'t>>>> =
            found.iter().map(|reached| self.behind(reached)).collect();
        let is_open = opened.is_some();
        if let Some(opened) = opened {
            self.show(site, opened.into_iter().flatten().collect());
        }
        is_open
    }

    fn show(&mut self, site: ImportSite, opened: Vec<Opened<'t>>) {
        if let Some(slot) = self.modules.slot(site) {
            self.opened[slot] = Some(opened);
        }
    }

    fn behind(&self, reached: &Destination<'t>) -> Option<Vec<Opened<'t>>> {
        let entrance = (!reached.rest.is_empty()).then(|| reached.clone());
        let mut opened = Vec::new();
        let mut shortest: HashMap<(ModuleNode, &str), usize> = HashMap::new();
        let mut queue = VecDeque::from([(reached.node, reached.rest.clone())]);
        while let Some((node, rest)) = queue.pop_front() {
            let Some((name, left)) = rest.split_first() else {
                opened.push(Opened {
                    module: node,
                    entrance: entrance.clone(),
                });
                continue;
            };
            let known = shortest.get(&(node, *name));
            if known.is_some_and(|known| *known <= left.len()) {
                continue;
            }
            shortest.insert((node, name), left.len());
            let sought = Sought {
                name,
                wanted: Wanted::Holder,
                from: node,
                own: None,
            };
            let looked = self.member(node, sought);
            if looked == Looked::Waiting {
                return None;
            }
            let found = looked.into_found().into_iter();
            queue.extend(found.map(|one| (one.node, [one.rest.as_slice(), left].concat())));
        }
        Some(opened)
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

    pub fn import(&self, site: ImportSite) -> &[Destination<'t>] {
        match self.settled(site) {
            Looked::Found(found) => found,
            Looked::Waiting | Looked::Outside | Looked::Missing => &[],
        }
    }

    pub fn mention(
        &self,
        node: ModuleNode,
        code: &RustFile<'t>,
        mention: &Mention,
    ) -> Vec<Destination<'t>> {
        let wanted = match mention.end {
            End::Item => Wanted::Item,
            End::Anything => Wanted::Anything,
        };
        let looked = self.follow(node, code, &mention.written, wanted, None);
        looked.into_found()
    }

    pub fn used(&self, node: ModuleNode, name: &'t str) -> Option<Vec<Destination<'t>>> {
        let sought = Sought {
            name,
            wanted: Wanted::Item,
            from: node,
            own: None,
        };
        let looked = self.lexical(node, sought);
        (looked != Looked::Missing).then(|| looked.into_found())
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
        let mut meanings = self.modules.meanings(root, name, root);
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
            let meanings = self.modules.meanings(node, sought.name, sought.from);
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
                    .filter(|reached| match sought.wanted {
                        Wanted::Item => !reached.rest.is_empty(),
                        Wanted::Holder => !self.is_value(reached),
                        Wanted::Anything => true,
                    })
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

    fn is_value(&self, reached: &Destination<'t>) -> bool {
        let [name] = reached.rest[..] else {
            return false;
        };
        let meanings = self.modules.meanings(reached.node, name, reached.node);
        let mut meanings = meanings.peekable();
        meanings.peek().is_some() && meanings.all(|meaning| meaning == Meaning::Value)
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
                let slot = self.modules.slot(site);
                let Some(opened) = slot.and_then(|slot| self.opened[slot].as_ref()) else {
                    all = all.and(Looked::Waiting);
                    continue;
                };
                let kept = (access == Access::Kept).then(|| Destination::module(at));
                let entry: Option<Destination<'t>> = entry.clone().or(kept);
                for Opened { module, entrance } in opened {
                    if !visited.insert(*module) {
                        continue;
                    }
                    let inner = Sought { from: at, ..sought };
                    let entry = entry.clone().or_else(|| entrance.clone());
                    match (self.direct(*module, inner), entry) {
                        (Looked::Missing, entry) => queue.push_back((*module, entry)),
                        (Looked::Found(_), Some(entry)) => {
                            all = all.and(Looked::one(entry.below(sought.name)));
                        }
                        (looked, _) => all = all.and(looked),
                    }
                }
            }
        }
        all
    }
}
