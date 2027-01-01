use rayon::prelude::*;
use wism_graph::{Edge, Export, Name, Target};

use crate::modules::{CodeFile, ModuleNode, Modules};
use crate::path::SEPARATOR;
use crate::paths::{Destination, Names};
use crate::symbols::Symbols;
use crate::syntax::{Import, Lead, RustFile, ScopeId, Written};

struct Found<'t> {
    written: &'t Written,
    import: Option<&'t Import<'t>>,
    reached: Vec<(ModuleNode, Vec<Destination<'t>>)>,
}

struct Reader<'t> {
    modules: &'t Modules<'t>,
    names: Names<'t>,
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

    fn targets(&self, found: &Found<'t>) -> Vec<(Target, Option<Name>, bool)> {
        let mut targets: Vec<(Target, Option<Name>, bool)> = Vec::new();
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
                match targets.iter_mut().find(|known| known.0 == target) {
                    Some(known) => known.2 &= is_test,
                    None => targets.push((target, name_of(found.import, &item), is_test)),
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
        symbols.use_names(&self.names);
        symbols.exports(read.source.file())
    }

    fn read(&self, file: usize, read: &'t CodeFile<'t>) -> (Vec<Edge>, Vec<Export>) {
        let CodeFile { source, code } = read;
        let imports = self.imports(file, code);
        let mut found: Vec<Found<'t>> = imports.chain(self.mentions(file, code)).collect();
        found.sort_by_key(|found| found.written.offset);
        let positions = source.positions();
        let mut edges = Vec::new();
        for one in &found {
            let targets = self.targets(one).into_iter();
            edges.extend(targets.map(|(target, name, is_test)| Edge {
                from: source.file(),
                specifier: code.specifier(one.written),
                target,
                at: positions.at(one.written.offset),
                names: name.into_iter().collect(),
                is_test,
            }));
        }
        (edges, self.exports(file, read, &found))
    }
}

pub fn read<'t>(
    modules: &'t Modules<'t>,
    files: &'t [CodeFile<'t>],
) -> Vec<(Vec<Edge>, Vec<Export>)> {
    let reader = Reader {
        modules,
        names: Names::new(modules, files),
    };
    files
        .par_iter()
        .enumerate()
        .map(|(file, read)| reader.read(file, read))
        .collect()
}
