use std::io::ErrorKind;
use std::path::Path;

use rayon::prelude::*;
use tracing::{Span, info_span};
use wism_graph::{FileId, Problem, Reading, Source};
use wism_script::{Listed, ScriptReader, Scripts};

enum Loaded {
    Script(Reading),
    Rust(Source),
    Unreadable(Problem),
}

fn load(root: &Path, reader: &mut ScriptReader<'_>, file: FileId, path: &str) -> Option<Loaded> {
    let is_script = wism_script::reads(path);
    if !is_script && !wism_rust::reads(path) {
        return None;
    }
    let _file = info_span!("wism.file", "code.file.path" = path).entered();
    let text = match std::fs::read_to_string(root.join(path)) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => return None,
        Err(error) => return Some(Loaded::Unreadable(Problem::unreadable(path, &error))),
    };
    let source = Source::new(file, path, text);
    Some(if is_script {
        Loaded::Script(reader.read(&source))
    } else {
        Loaded::Rust(source)
    })
}

fn load_all(root: &Path, files: &[String]) -> Vec<Loaded> {
    let scripts = Scripts::new(root);
    let listed = Listed::new(files);
    let parent = Span::current();
    let loaded = files
        .par_iter()
        .enumerate()
        .map_init(
            || scripts.reader(&listed),
            |reader, (index, path)| {
                parent.in_scope(|| load(root, reader, FileId::new(index), path))
            },
        )
        .flatten_iter()
        .collect();
    rayon::spawn(move || drop(scripts));
    loaded
}

pub fn collect(root: &Path, files: &[String]) -> Reading {
    let mut all = Reading::default();
    let mut sources = Vec::new();
    for loaded in load_all(root, files) {
        match loaded {
            Loaded::Script(read) => all.append(read),
            Loaded::Rust(source) => sources.push(source),
            Loaded::Unreadable(problem) => all.problems.push(problem),
        }
    }
    all.append(wism_rust::read(&sources));
    all.edges.sort_by_key(|edge| edge.from);
    all.exports.sort_by_key(|export| export.file);
    all.problems.sort();
    all.problems.dedup();
    all
}

#[cfg(test)]
mod tests {
    use super::collect;
    use wism_fixture::{Checkout, names, shown};
    use wism_graph::{Problem, Reading};

    fn collected(entries: &[(&str, &str)]) -> Reading {
        let checkout = Checkout::new(entries);
        collect(checkout.root(), &names(entries))
    }

    fn places(problems: &[Problem]) -> Vec<String> {
        problems
            .iter()
            .map(|problem| format!("{} {}:{}", problem.rule, problem.path, problem.at.line))
            .collect()
    }

    #[test]
    fn collects_edges_in_the_order_of_the_files() {
        let entries = [
            (
                "crates/core/src/entities/note.rs",
                "\n\nuse crate::app::run;\n",
            ),
            (
                "libs/kit/src/entities/job/index.ts",
                "import { run } from \"../../features/run-kit/index.ts\";\nexport const job = 1;\n",
            ),
            (
                "crates/core/src/app.rs",
                "use crate::entities;\npub fn run() {}\npub fn stop() {}\n",
            ),
            ("crates/core/Cargo.toml", ""),
            ("libs/kit/src/features/run-kit/index.ts", ""),
            ("notes.txt", "import \"./y.ts\";\n"),
            ("tools/loose.rs", "use crate::x::y;\n"),
        ];
        let paths = names(&entries);
        let found = collected(&entries);
        assert_eq!(
            shown(&paths, &found.edges),
            [
                "crates/core/src/entities/note.rs:3:5 app::run @ crates/core/src/app.rs",
                "libs/kit/src/entities/job/index.ts:1:21 libs/kit/src/features/run-kit/index.ts",
                "crates/core/src/app.rs:1:5 entities @ nowhere",
                "tools/loose.rs:1:5 x::y @ tools/loose.rs",
            ]
        );
        let exports = found.exports.iter();
        let exports: Vec<String> = exports
            .map(|one| format!("{} {} {}", paths[one.file.index()], one.name, one.component))
            .collect();
        assert_eq!(
            exports,
            [
                "libs/kit/src/entities/job/index.ts job 0",
                "crates/core/src/app.rs run 0",
                "crates/core/src/app.rs stop 1",
            ]
        );
        assert_eq!(found.problems, []);
    }

    #[test]
    fn skips_listed_files_that_are_gone() {
        let checkout = Checkout::new(&[]);
        let found = collect(checkout.root(), &names(&[("gone.ts", ""), ("gone.rs", "")]));
        assert_eq!((found.edges, found.problems), (Vec::new(), Vec::new()));
    }

    #[test]
    fn reports_files_that_it_cannot_read() {
        let checkout = Checkout::new(&[("ok.ts", ""), ("folder.ts/ok.ts", "")]);
        std::fs::write(checkout.root().join("bad.ts"), [0xff, 0xfe])
            .expect("the fixture file is written");
        let found = collect(
            checkout.root(),
            &["ok.ts", "folder.ts", "folder.ts/ok.ts", "bad.ts"].map(ToOwned::to_owned),
        );
        assert_eq!(
            places(&found.problems),
            ["utf8 bad.ts:1", "unreadable folder.ts:1"]
        );
    }

    #[test]
    fn reports_every_file_that_does_not_parse_once() {
        let entries = [
            ("kit/Cargo.toml", "[package]\nname =\n"),
            ("kit/src/a.rs", "pub fn run() {}\n"),
            ("kit/src/lib.rs", "use crate::a::run;\n"),
            ("kit/src/open.rs", "\nfn open() {\n"),
            ("src/a.ts", "import \"./c.ts\";\n"),
            ("src/b.ts", "import \"./c.ts\";\n"),
            ("src/c.ts", "\nconst = ;\n"),
            ("tsconfig.json", "{\n"),
        ];
        let paths = names(&entries);
        let found = collected(&entries);
        assert_eq!(
            places(&found.problems),
            [
                "syntax kit/Cargo.toml:2",
                "syntax kit/src/open.rs:2",
                "syntax src/c.ts:2",
                "syntax tsconfig.json:2",
            ]
        );
        assert_eq!(
            shown(&paths, &found.edges),
            [
                "kit/src/lib.rs:1:5 a::run @ kit/src/a.rs",
                "src/a.ts:1:8 src/c.ts",
                "src/b.ts:1:8 src/c.ts",
            ]
        );
    }
}
