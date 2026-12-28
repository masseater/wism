#[cfg(test)]
mod any_crate;
mod names;

use rayon::prelude::*;

use crate::import::{Edge, Target};
use crate::locate_modules::{RustSource, Tree};
use crate::read_rust::{RustFile, Written};
use crate::text::Positions;

use names::{Names, Reached};

const ROOTED: [&str; 3] = ["crate", "self", "super"];
const SEPARATOR: &str = "::";

struct Reader<'t> {
    tree: &'t Tree<'t>,
    sources: &'t [RustSource<'t>],
    names: Names<'t>,
}

struct Found<'t> {
    written: &'t Written,
    target: Target,
    wildcard: bool,
}

fn specifier(read: &RustFile<'_>, written: &Written) -> String {
    let names = read.segments(written).join(SEPARATOR);
    if written.is_rooted {
        format!("{SEPARATOR}{names}")
    } else {
        names
    }
}

impl<'t> Reader<'t> {
    fn target(&self, reached: &Reached<'_>) -> Target {
        Target::Module {
            path: self.tree.path_of(reached.node, &reached.rest),
            file: self
                .tree
                .file_of(reached.node)
                .map(|file| self.sources[file].index),
        }
    }

    fn put<'r>(
        &self,
        written: &'t Written,
        wildcard: bool,
        reached: impl Iterator<Item = &'r Reached<'t>>,
        found: &mut Vec<Found<'t>>,
    ) where
        't: 'r,
    {
        let first = found.len();
        for target in reached.map(|reached| self.target(reached)) {
            if found[first..].iter().all(|edge| edge.target != target) {
                found.push(Found {
                    written,
                    target,
                    wildcard,
                });
            }
        }
    }

    fn found_in(&self, file: usize) -> Vec<Found<'t>> {
        let read = &self.sources[file].read;
        let mut found = Vec::new();
        for (index, import) in read.imports.iter().enumerate() {
            let written = &import.written;
            let nodes = self.tree.nodes_of(file, written);
            let reached = nodes.flat_map(|node| self.names.import(node, index));
            let wildcard = import.is_glob && import.is_public;
            self.put(written, wildcard, reached, &mut found);
        }
        for mention in &read.mentions {
            let written = &mention.written;
            let segments = read.segments(written);
            let is_rooted = written.is_rooted || ROOTED.contains(&segments[0]);
            let nodes = self.tree.nodes_of(file, written);
            let reached: Vec<Reached<'t>> = nodes
                .flat_map(|node| self.names.path(node, read, mention))
                .filter(|reached| is_rooted || reached.node != reached.known)
                .collect();
            self.put(written, false, reached.iter(), &mut found);
        }
        found.sort_by_key(|found| found.written.offset);
        found
    }

    fn edges_of(&self, file: usize) -> Vec<Edge> {
        let source = &self.sources[file];
        let lines = Positions::new(source.text);
        self.found_in(file)
            .into_iter()
            .map(|found| Edge {
                from: source.index,
                specifier: specifier(&source.read, found.written),
                target: found.target,
                at: lines.position(found.written.offset),
                wildcard: found.wildcard,
            })
            .collect()
    }
}

pub fn edges<'t>(tree: &'t Tree<'t>, sources: &'t [RustSource<'t>]) -> Vec<Vec<Edge>> {
    let reader = Reader {
        tree,
        sources,
        names: Names::new(tree, sources),
    };
    (0..sources.len())
        .into_par_iter()
        .map(|file| reader.edges_of(file))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::edges;
    use crate::fixture::{files, shown};
    use crate::locate_modules::{Tree, sources_and_packages};

    fn found(entries: &[(&str, &str)]) -> Vec<String> {
        let (sources, packages) = sources_and_packages(entries);
        let paths = files(&entries.iter().map(|(path, _)| *path).collect::<Vec<_>>());
        shown(
            &paths,
            &edges(&Tree::new(&sources, &packages), &sources).concat(),
        )
    }

    fn from_sync(text: &str) -> Vec<String> {
        found(&[
            ("Cargo.toml", ""),
            ("src/lib.rs", "mod entities;\nmod features;\nmod shared;\n"),
            ("src/entities.rs", "pub mod note;\npub enum Kind { A }\n"),
            ("src/entities/note.rs", "pub struct Note;\n"),
            ("src/features.rs", "mod sync;\n"),
            ("src/features/sync.rs", text),
            ("src/shared.rs", ""),
        ])
    }

    #[test]
    fn resolves_crate_self_and_super_paths() {
        assert_eq!(
            from_sync(
                "use crate::{entities::note, shared::lib};\nuse super::super::entities::note::Note;\nfn run() { self::inner::go(); }\nuse super::super::super::x;\n"
            ),
            [
                "src/features/sync.rs:1:13 entities::note @ src/entities/note.rs",
                "src/features/sync.rs:1:29 shared::lib @ src/shared.rs",
                "src/features/sync.rs:2:5 entities::note::Note @ src/entities/note.rs",
                "src/features/sync.rs:3:12 features::sync::inner::go @ src/features/sync.rs",
            ]
        );
    }

    #[test]
    fn reads_renames_globs_and_skips_other_crates() {
        assert_eq!(
            from_sync(
                "use crate::shared::text as t;\npub use crate::entities::*;\nuse crate::entities::note::{self, Note as N};\nuse ::std::fmt;\nuse std::io::Read;\nfn f() { let _ = core::mem::take(&mut 1); }\n"
            ),
            [
                "src/features/sync.rs:1:5 shared::text @ src/shared.rs",
                "src/features/sync.rs:2:9 entities @ src/entities.rs *",
                "src/features/sync.rs:3:29 entities::note @ src/entities/note.rs",
                "src/features/sync.rs:3:35 entities::note::Note @ src/entities/note.rs",
            ]
        );
    }

    #[test]
    fn follows_the_names_that_an_import_brings_in() {
        assert_eq!(
            from_sync(
                "use crate::entities;\nuse entities::note as n;\nfn f() { n::run(); entities::note::run(); entities::run(); }\nmod inner { use super::*; fn g() { entities::note::run(); } }\n"
            ),
            [
                "src/features/sync.rs:1:5 entities @ src/entities.rs",
                "src/features/sync.rs:2:5 entities::note @ src/entities/note.rs",
                "src/features/sync.rs:3:20 entities::note::run @ src/entities/note.rs",
                "src/features/sync.rs:4:17 features::sync @ src/features/sync.rs",
                "src/features/sync.rs:4:36 entities::note::run @ src/entities/note.rs",
            ]
        );
    }

    #[test]
    fn follows_the_name_that_the_crate_gives_itself() {
        assert_eq!(
            found(&[
                ("Cargo.toml", ""),
                (
                    "src/lib.rs",
                    "extern crate self as kit;\nextern crate alloc;\nmod a;\nmod b;\n"
                ),
                ("src/a.rs", "pub fn go() {}\n"),
                (
                    "src/b.rs",
                    "use ::kit::a;\nuse kit::a::go;\nuse ::alloc::vec;\nfn f() { ::kit::a::go(); wrap!(::kit::a::go(), a::b::go()); kit::go(); }\n"
                ),
            ]),
            [
                "src/b.rs:1:7 a @ src/a.rs",
                "src/b.rs:2:5 a::go @ src/a.rs",
                "src/b.rs:4:12 a::go @ src/a.rs",
                "src/b.rs:4:34 a::go @ src/a.rs",
                "src/b.rs:4:61 go @ src/lib.rs",
            ]
        );
    }

    #[test]
    fn prefers_the_nearest_name() {
        assert_eq!(
            from_sync(
                "use crate::entities;\nfn f() { use crate::shared as entities; entities::note::x(); }\nmod entities2 { mod note; fn g() { note::x(); } }\nfn h() { mod entities { pub mod note {} } entities::note::x(); }\n"
            ),
            [
                "src/features/sync.rs:1:5 entities @ src/entities.rs",
                "src/features/sync.rs:2:14 shared @ src/shared.rs",
                "src/features/sync.rs:4:43 features::sync::entities::note::x @ src/features/sync.rs",
            ]
        );
    }

    #[test]
    fn keeps_the_entrance_of_a_path_that_another_file_exports_again() {
        assert_eq!(
            found(&[
                ("Cargo.toml", ""),
                (
                    "src/lib.rs",
                    "mod a;\nmod user;\npub use a::deep;\npub use a::deep::*;\nuse a::deep as hidden;\n"
                ),
                ("src/a.rs", "pub mod deep;\n"),
                ("src/a/deep.rs", "pub mod b;\n"),
                (
                    "src/user.rs",
                    "use crate::{b, deep::b as c, hidden::b as d};\n"
                ),
            ])[3..],
            [
                "src/user.rs:1:13 b @ src/lib.rs",
                "src/user.rs:1:16 deep::b @ src/lib.rs",
                "src/user.rs:1:30 a::deep::b @ src/a/deep.rs",
            ]
        );
    }

    #[test]
    fn leads_to_the_entrance_that_hides_a_module_behind_an_item_of_its_name() {
        assert_eq!(
            found(&[
                ("Cargo.toml", ""),
                (
                    "src/lib.rs",
                    "mod by_glob;\nmod by_name;\nmod open;\nmod shut;\nmod user;\n"
                ),
                ("src/by_glob.rs", "mod run;\npub use self::run::*;\n"),
                ("src/by_glob/run.rs", "pub fn run() {}\n"),
                (
                    "src/by_name.rs",
                    "mod near;\nmod run;\npub use self::run::run;\n"
                ),
                ("src/by_name/near.rs", "use super::run;\n"),
                ("src/by_name/run.rs", "pub fn run() {}\n"),
                (
                    "src/open.rs",
                    "pub mod run;\npub use self::run::run;\npub mod inner { mod run {} pub fn run() {} }\n"
                ),
                ("src/open/run.rs", "pub fn run() {}\n"),
                ("src/shut.rs", "mod run;\n"),
                ("src/shut/run.rs", "pub fn run() {}\n"),
                (
                    "src/user.rs",
                    "use crate::by_glob::run as a;\nuse crate::by_name::run as b;\nuse crate::open::run as c;\nuse crate::open::inner::run as d;\nuse crate::shut::run as e;\n"
                ),
            ]),
            [
                "src/by_glob.rs:2:9 by_glob::run @ src/by_glob/run.rs *",
                "src/by_name.rs:3:9 by_name::run::run @ src/by_name/run.rs",
                "src/by_name/near.rs:1:5 by_name::run @ src/by_name/run.rs",
                "src/open.rs:2:9 open::run::run @ src/open/run.rs",
                "src/user.rs:1:5 by_glob::run @ src/by_glob.rs",
                "src/user.rs:2:5 by_name::run @ src/by_name.rs",
                "src/user.rs:3:5 open::run @ src/open/run.rs",
                "src/user.rs:4:5 open::inner::run @ src/open.rs",
                "src/user.rs:5:5 shut::run @ src/shut/run.rs",
            ]
        );
    }

    #[test]
    fn reads_paths_inside_macros_and_attributes() {
        assert_eq!(
            from_sync(
                "log!(\"{}\", crate::entities::note::go());\nwrap! { use crate::shared::x; fn f() { x::y(); } }\n#[serde(with = \"crate::entities::note\")]\nstruct A;\nmacro_rules! m { () => { $crate::shared::y() } }\nfn q() { quote! { crate::shared::z }; }\n#[doc = \"crate::shared\"]\nstruct B;\n"
            ),
            [
                "src/features/sync.rs:1:12 entities::note::go @ src/entities/note.rs",
                "src/features/sync.rs:2:13 shared::x @ src/shared.rs",
                "src/features/sync.rs:3:16 entities::note @ src/entities/note.rs",
                "src/features/sync.rs:5:27 shared::y @ src/shared.rs",
            ]
        );
    }

    #[test]
    fn keeps_what_a_macro_imports_inside_the_function_that_calls_it() {
        assert_eq!(
            found(&[
                ("Cargo.toml", ""),
                (
                    "src/lib.rs",
                    "mod a;\nmod b;\nuse a as near;\nfn f() { wrap! { use crate::b as near; } near::c::go(); }\nfn g() { near::c::go(); }\n"
                ),
                ("src/a.rs", "pub mod c;\n"),
                ("src/a/c.rs", "pub fn go() {}\n"),
                ("src/b.rs", "pub mod c;\n"),
                ("src/b/c.rs", "pub fn go() {}\n"),
            ])[2..],
            [
                "src/lib.rs:4:42 b::c::go @ src/b/c.rs",
                "src/lib.rs:5:10 a::c::go @ src/a/c.rs",
            ]
        );
    }

    #[test]
    fn gives_one_edge_to_every_file_that_a_path_may_mean() {
        assert_eq!(
            found(&[
                ("Cargo.toml", ""),
                (
                    "src/lib.rs",
                    "#[cfg_attr(unix, path = \"unix.rs\")]\nmod system;\nuse system::run;\n"
                ),
                ("src/system.rs", "pub fn run() {}\n"),
                ("src/unix.rs", "pub fn run() {}\n"),
            ]),
            [
                "src/lib.rs:3:5 system::run @ src/unix.rs",
                "src/lib.rs:3:5 system::run @ src/system.rs",
            ]
        );
    }

    #[test]
    fn reads_a_file_in_every_crate_that_declares_it() {
        assert_eq!(
            found(&[
                ("Cargo.toml", ""),
                ("src/lib.rs", "mod a;\nmod b;\nmod c;\n"),
                ("src/main.rs", "mod a;\nmod b;\nmod c { pub mod x {} }\n"),
                ("src/a.rs", "use crate::b::x;\nuse crate::c::x;\n"),
                ("src/b.rs", ""),
                ("src/c.rs", "pub mod x {}\n"),
            ]),
            [
                "src/a.rs:1:5 b::x @ src/b.rs",
                "src/a.rs:2:5 c::x @ src/c.rs",
                "src/a.rs:2:5 c::x @ src/main.rs",
            ]
        );
    }

    #[test]
    fn ends_with_imports_that_wait_for_each_other() {
        assert_eq!(
            found(&[
                ("Cargo.toml", ""),
                (
                    "src/lib.rs",
                    "mod a { pub use super::b::*; }\nmod b { pub use super::a::*; }\nuse a::x;\nuse y::z;\nuse z::y;\n"
                ),
            ]),
            [
                "src/lib.rs:1:17 b @ src/lib.rs *",
                "src/lib.rs:2:17 a @ src/lib.rs *",
                "src/lib.rs:3:5 a::x @ src/lib.rs",
            ]
        );
    }
}
