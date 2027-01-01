use std::collections::HashSet;

use wism_graph::{Components, Export, FileId};

use crate::modules::Modules;
use crate::paths::{Destination, Names};
use crate::syntax::{Import, ImportKind, ItemId, ItemKind, Lead, RustFile, Use, UseKind, Written};

pub struct Symbols<'t> {
    modules: &'t Modules<'t>,
    file: usize,
    code: &'t RustFile<'t>,
    components: Components,
    handed_on: Vec<(&'t str, ItemId)>,
}

impl<'t> Symbols<'t> {
    pub fn new(modules: &'t Modules<'t>, file: usize, code: &'t RustFile<'t>) -> Self {
        let mut components = Components::new(code.items().len());
        for pair in code.named().windows(2) {
            if let [(name, item), (next, other)] = pair
                && name == next
            {
                components.join(item.index(), other.index());
            }
        }
        Self {
            modules,
            file,
            code,
            components,
            handed_on: Vec::new(),
        }
    }

    pub fn reach(&mut self, written: &Written, reached: &[Destination<'t>]) {
        if let Some(item) = written.item.filter(|_| !written.is_test) {
            self.join(item, reached);
        }
    }

    pub fn import(&mut self, import: &Import<'t>, reached: &[Destination<'t>]) {
        let written = &import.written;
        self.reach(written, reached);
        if !import.visibility.is_public() || written.item.is_some() || written.is_test {
            return;
        }
        let own = reached.iter().filter_map(|one| Some((one, self.own(one)?)));
        let mut found: Vec<(&'t str, ItemId)> = match import.kind {
            ImportKind::Named(Some(bound)) => own.map(|(_, item)| (bound, item)).collect(),
            ImportKind::Glob => own
                .flat_map(|(one, item)| {
                    let scope = self.modules.place(one.node).map(|(_, scope)| scope);
                    let names = scope.map(|scope| self.code.public_names(scope));
                    names.into_iter().flatten().map(move |name| (name, item))
                })
                .collect(),
            ImportKind::Named(None) => Vec::new(),
        };
        if reached.is_empty() {
            found.extend(self.unbound(import));
        }
        self.handed_on.append(&mut found);
    }

    pub fn use_names(&mut self, names: &Names<'t>) {
        for one in self.code.uses() {
            let Use {
                item,
                name,
                kind,
                scope,
            } = one;
            let named = |is: fn(ItemKind) -> bool| {
                let mut items = self.code.items_named(name);
                items.find(|(_, item)| is(item.kind)).map(|(item, _)| item)
            };
            let own = match kind {
                UseKind::Macro => named(|kind| kind == ItemKind::Macro),
                UseKind::Pattern => named(|kind| kind == ItemKind::Constant),
                UseKind::Name | UseKind::Type => {
                    let node = self.modules.nodes_of(self.file, *scope).next();
                    match node.and_then(|node| names.used(node, name)) {
                        Some(reached) => {
                            self.join(*item, &reached);
                            None
                        }
                        None => named(|kind| kind != ItemKind::Macro),
                    }
                }
            };
            if let Some(own) = own {
                self.components.join(item.index(), own.index());
            }
        }
    }

    pub fn exports(self, file: FileId) -> Vec<Export> {
        let items = self.code.items().iter();
        let declared = items.filter(|item| item.visibility.is_public() && !item.is_test);
        let declared = declared.filter_map(|item| {
            let name = item.name?;
            let (id, _) = self.code.items_named(name).next()?;
            Some((name, id))
        });
        let mut known = HashSet::new();
        let all: Vec<(&'t str, ItemId)> = declared
            .chain(self.handed_on.iter().copied())
            .filter(|(name, _)| known.insert(*name))
            .collect();
        let numbers = self
            .components
            .numbered(all.iter().map(|(_, item)| item.index()));
        all.into_iter()
            .zip(numbers)
            .map(|((name, _), component)| Export {
                file,
                name: name.to_owned(),
                component,
            })
            .collect()
    }

    fn own(&self, reached: &Destination<'t>) -> Option<ItemId> {
        let (file, scope) = self.modules.place(reached.node)?;
        let is_own = file == self.file;
        is_own.then(|| self.code.item_around(scope, reached.rest.first().copied()))?
    }

    fn join(&mut self, item: ItemId, reached: &[Destination<'t>]) {
        let own: Vec<ItemId> = reached.iter().filter_map(|one| self.own(one)).collect();
        for other in own {
            self.components.join(item.index(), other.index());
        }
    }

    fn unbound(&self, import: &Import<'t>) -> Option<(&'t str, ItemId)> {
        let ImportKind::Named(Some(bound)) = import.kind else {
            return None;
        };
        let mut names = self.code.names(&import.written);
        let name = names
            .next()
            .filter(|_| names.len() == 0 && import.written.lead == Lead::Name)?;
        let (item, _) = self.code.items_named(name).next()?;
        Some((bound, item))
    }
}
