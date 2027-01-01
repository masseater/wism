use rayon::prelude::*;
use wism_graph::{Edge, Export, Name, Target};

use crate::modules::{CodeFile, ModuleNode, Modules};
use crate::path::SEPARATOR;
use crate::paths::{Destination, Names};
use crate::symbols::Symbols;
use crate::syntax::{Import, ItemKind, Lead, RustFile, ScopeId, UseKind, Written};

struct Found<'t> {
    written: &'t Written,
    import: Option<&'t Import<'t>>,
    reached: Vec<(ModuleNode, Vec<Destination<'t>>)>,
}

struct Reader<'t> {
    modules: &'t Modules<'t>,
    names: &'t Names<'t>,
}

fn name_of(import: Option<&Import<'_>>, item: &[&str]) -> Option<Name> {
    let handed_on = import.filter(|import| import.is_public);
    if import.is_some_and(|import| import.is_glob) {
        return Some(if handed_on.is_some() {
            Name::every_exported()
        } else {
            Name::every()
        });
    }
    let name = *item.first()?;
    Some(match handed_on.and_then(|import| import.bound) {
        Some(bound) => Name::exported(name, bound),
        None => Name::used(name),
    })
}

fn names_of<'t>(
    import: Option<&Import<'t>>,
    one: &Destination<'t>,
    item: &[&str],
    used: &[(ModuleNode, &'t str)],
) -> Vec<Name> {
    let named = name_of(import, item);
    let mut names = Vec::new();
    if named.as_ref().is_some_and(|name| name.exported.is_some()) {
        let here = used.iter().filter(|(node, name)| {
            *node == one.node && one.rest.first().is_none_or(|first| first == name)
        });
        for (_, name) in here {
            let taken = Name::used(*item.first().unwrap_or(name));
            if !names.contains(&taken) {
                names.push(taken);
            }
        }
    }
    names.extend(named);
    names
}

impl<'t> Reader<'t> {
    fn imports(&self, file: usize, code: &'t RustFile<'t>) -> impl Iterator<Item = Found<'t>> {
        code.imports().map(move |(id, import)| Found {
            written: &import.written,
            import: Some(import),
            reached: self
                .modules
                .sites(file, id)
                .map(|site| (site.node, self.names.import(site).to_vec()))
                .collect(),
        })
    }

    fn mentions(&self, file: usize, code: &'t RustFile<'t>) -> impl Iterator<Item = Found<'t>> {
        code.mentions().iter().map(move |mention| Found {
            written: &mention.written,
            import: None,
            reached: self
                .modules
                .nodes_of(file, mention.written.scope)
                .map(|node| (node, self.names.mention(node, code, mention)))
                .collect(),
        })
    }

    fn is_constant(&self, one: &Destination<'t>) -> bool {
        let name = one.rest.first();
        let file = self.modules.file(self.modules.module_of_file(one.node));
        name.zip(file).is_some_and(|(name, file)| {
            let mut items = file.code.items_named(name);
            items.any(|(_, item)| item.kind == ItemKind::Constant)
        })
    }

    fn used(
        &self,
        file: usize,
        code: &'t RustFile<'t>,
        found: &[Found<'t>],
    ) -> Vec<(ModuleNode, &'t str)> {
        if !code.hands_on() {
            return Vec::new();
        }
        let mentions = found
            .iter()
            .filter(|one| {
                one.import.is_none() && one.written.lead == Lead::Name && !one.written.is_test
            })
            .flat_map(|one| one.reached.iter().flat_map(|(_, reached)| reached.clone()));
        let names = code.uses().iter().flat_map(|one| {
            let nodes = self.modules.nodes_of(file, one.scope);
            let reached =
                nodes.flat_map(|node| self.names.used(node, one.name).unwrap_or_default());
            reached.filter(|reached| one.kind != UseKind::Pattern || self.is_constant(reached))
        });
        mentions
            .chain(names)
            .filter_map(|one| Some((one.node, *one.rest.first()?)))
            .collect()
    }

    fn targets(
        &self,
        found: &Found<'t>,
        used: &[(ModuleNode, &'t str)],
    ) -> Vec<(Target, Vec<Name>, bool)> {
        let mut targets: Vec<(Target, Vec<Name>, bool)> = Vec::new();
        for (from, reached) in &found.reached {
            let is_test = found.written.is_test || self.modules.is_test(*from);
            let own = self.modules.module_of_file(*from);
            let is_whole = found.import.is_some() || found.written.lead != Lead::Name;
            for one in reached.iter().filter(|one| is_whole || one.leaves()) {
                let module = self.modules.module_of_file(one.node);
                let mut item = self.modules.names_between(module, one.node);
                item.extend(&one.rest);
                let target = Target::Module {
                    crate_file: self.modules.crate_of(own).to_owned(),
                    from: self.modules.path_of(own),
                    module: self.modules.path_of(module),
                    item: item.join(SEPARATOR),
                    file: self.modules.file(module).map(|file| file.source.file()),
                };
                if let Some(known) = targets.iter_mut().find(|known| known.0 == target) {
                    known.2 &= is_test;
                } else {
                    let names = names_of(found.import, one, &item, used);
                    targets.push((target, names, is_test));
                }
            }
        }
        targets
    }

    fn exports(&self, file: usize, read: &'t CodeFile<'t>, found: &[Found<'t>]) -> Vec<Export> {
        let mut nodes = self.modules.nodes_of(file, ScopeId::FILE);
        if nodes.all(|node| self.modules.is_test(node)) {
            return Vec::new();
        }
        let mut symbols = Symbols::new(self.modules, file, &read.code);
        for Found {
            written,
            import,
            reached,
        } in found
        {
            let Some((_, reached)) = reached.first() else {
                continue;
            };
            match import {
                Some(import) => symbols.import(import, reached),
                None => symbols.reach(written, reached),
            }
        }
        symbols.use_names(self.names);
        symbols.exports(read.source.file())
    }

    fn read(&self, file: usize, read: &'t CodeFile<'t>) -> (Vec<Edge>, Vec<Export>) {
        let CodeFile { source, code } = read;
        let imports = self.imports(file, code);
        let mut found: Vec<Found<'t>> = imports.chain(self.mentions(file, code)).collect();
        found.sort_by_key(|found| found.written.offset);
        let used = self.used(file, code, &found);
        let positions = source.positions();
        let mut edges = Vec::new();
        for one in &found {
            let targets = self.targets(one, &used).into_iter();
            edges.extend(targets.map(|(target, names, is_test)| Edge {
                from: source.file(),
                specifier: code.specifier(one.written),
                target,
                at: positions.at(one.written.offset),
                names,
                is_test,
            }));
        }
        (edges, self.exports(file, read, &found))
    }
}

pub fn read<'t>(
    modules: &'t Modules<'t>,
    names: &'t Names<'t>,
    files: &'t [CodeFile<'t>],
) -> Vec<(Vec<Edge>, Vec<Export>)> {
    let reader = Reader { modules, names };
    files
        .par_iter()
        .enumerate()
        .map(|(file, read)| reader.read(file, read))
        .collect()
}
