use std::collections::BTreeSet;
use std::io::ErrorKind;
use std::path::PathBuf;

use rayon::prelude::*;
use tracing::info_span;

use crate::collect_imports::{Scripts, links};
use crate::import::{Collected, Problem};
use crate::locate_modules::{Package, RustSource, Tree};
use crate::read_rust::read;
use crate::resolve_paths::edges;
use crate::text::{Lines, has_extension, parent, without_mark};
use crate::transfer::encode;

const SCRIPTS: [&str; 8] = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];
const RUST: [&str; 1] = ["rs"];
const MARKDOWN: [&str; 1] = ["md"];
const MANIFEST: &str = "Cargo.toml";

#[derive(Clone, Copy)]
enum Kind {
    Script,
    Rust,
    Markdown,
    Manifest,
}

enum Read {
    Whole(Collected),
    Source(RustSource),
    Package(Package, Option<Problem>),
}

fn kind_of(path: &str) -> Option<Kind> {
    if has_extension(path, &SCRIPTS) {
        Some(Kind::Script)
    } else if has_extension(path, &RUST) {
        Some(Kind::Rust)
    } else if has_extension(path, &MARKDOWN) {
        Some(Kind::Markdown)
    } else if path.rsplit('/').next() == Some(MANIFEST) {
        Some(Kind::Manifest)
    } else {
        None
    }
}

fn stopped(problem: Problem) -> Read {
    Read::Whole(Collected {
        problems: vec![problem],
        ..Collected::default()
    })
}

fn read_source(path: &str, text: &str) -> Read {
    match read(text) {
        Ok(read) => Read::Source(RustSource {
            path: path.to_owned(),
            read,
        }),
        Err(unparsed) => stopped(Problem::syntax(path, unparsed.at, unparsed.reason)),
    }
}

fn read_package(path: &str, text: &str) -> Read {
    let dir = parent(path);
    match Package::read(dir, text) {
        Ok(package) => Read::Package(package, None),
        Err(unparsed) => {
            let at = Lines::new(text).position(unparsed.offset);
            let problem = Problem::syntax(path, at, unparsed.reason);
            Read::Package(Package::new(dir), Some(problem))
        }
    }
}

pub struct Collector {
    root: PathBuf,
}

impl Collector {
    #[must_use]
    pub const fn new(root: PathBuf) -> Self {
        Self { root }
    }

    fn read(&self, scripts: &Scripts, path: &str, kind: Kind) -> Option<Read> {
        let text = match std::fs::read_to_string(self.root.join(path)) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => return None,
            Err(error) => return Some(stopped(Problem::unreadable(path, &error))),
        };
        let text = without_mark(&text);
        Some(match kind {
            Kind::Script => Read::Whole(scripts.read(path, text)),
            Kind::Markdown => Read::Whole(Collected {
                edges: links(path, text),
                ..Collected::default()
            }),
            Kind::Rust => read_source(path, text),
            Kind::Manifest => read_package(path, text),
        })
    }

    #[must_use]
    pub fn collect(&self, files: &[String]) -> Collected {
        let scripts = Scripts::new(&self.root);
        let parent = tracing::Span::current();
        let read: Vec<Read> = files
            .par_iter()
            .filter_map(|path| {
                let kind = kind_of(path)?;
                let _file =
                    info_span!(parent: &parent, "wism.file", "code.file.path" = path.as_str())
                        .entered();
                self.read(&scripts, path, kind)
            })
            .collect();
        joined(read)
    }
}

fn joined(read: Vec<Read>) -> Collected {
    let mut sources = Vec::new();
    let mut packages = Vec::new();
    let mut parts = Vec::with_capacity(read.len());
    let mut problems = BTreeSet::new();
    for one in read {
        match one {
            Read::Whole(collected) => {
                problems.extend(collected.problems);
                parts.push(Some(collected.edges));
            }
            Read::Source(source) => {
                sources.push(source);
                parts.push(None);
            }
            Read::Package(package, problem) => {
                packages.push(package);
                problems.extend(problem);
            }
        }
    }
    let _resolve = info_span!("wism.resolve_rust", "wism.files" = sources.len()).entered();
    let tree = Tree::new(&sources, &packages);
    let mut rust = edges(&tree, &sources).into_iter();
    Collected {
        edges: parts
            .into_iter()
            .flat_map(|part| part.or_else(|| rust.next()).unwrap_or_default())
            .collect(),
        modules: tree.modules(),
        problems: problems.into_iter().collect(),
    }
}

#[must_use]
pub fn graph(root: PathBuf, files: Vec<String>) -> Vec<u32> {
    let collected =
        info_span!("wism.collect_imports").in_scope(|| Collector::new(root).collect(&files));
    info_span!("wism.encode", "wism.edges" = collected.edges.len())
        .in_scope(|| encode(files, &collected))
}

#[cfg(test)]
mod tests {
    use super::Collector;
    use crate::fixture::{Tree, files, shown};
    use crate::import::{Collected, Problem};

    fn collect(entries: &[(&str, &str)]) -> Collected {
        let tree = Tree::new(entries);
        Collector::new(tree.root.clone()).collect(&Tree::names(entries))
    }

    fn places(problems: &[Problem]) -> Vec<String> {
        problems
            .iter()
            .map(|problem| format!("{} {}:{}", problem.rule, problem.path, problem.at.line))
            .collect()
    }

    #[test]
    fn collects_edges_in_the_order_of_the_files() {
        let found = collect(&[
            (
                "crates/core/src/entities/note.rs",
                "\n\nuse crate::app::run;\n",
            ),
            (
                "libs/kit/src/entities/job/index.ts",
                "import { run } from \"../../features/run-kit/index.ts\";\n",
            ),
            ("crates/core/src/app.rs", "use crate::entities;\n"),
            ("crates/core/Cargo.toml", ""),
            ("libs/kit/README.md", "# kit\n\n[gone](./gone.md)\n"),
            ("libs/kit/src/features/run-kit/index.ts", ""),
            ("notes.txt", "[x](./y.md)\n"),
            ("tools/loose.rs", "use crate::x::y;\n"),
        ]);
        assert_eq!(
            shown(&found.edges),
            [
                "crates/core/src/entities/note.rs:3:5 app::run @ crates/core/src/app.rs",
                "libs/kit/src/entities/job/index.ts:1:21 libs/kit/src/features/run-kit/index.ts",
                "crates/core/src/app.rs:1:5 entities @ nowhere",
                "libs/kit/README.md:3:1 libs/kit/gone.md",
                "tools/loose.rs:1:5 x::y @ tools/loose.rs",
            ]
        );
        let modules: Vec<String> = found
            .modules
            .iter()
            .map(|module| format!("{} {}", module.file, module.path.join("::")))
            .collect();
        assert_eq!(
            modules,
            [
                "crates/core/src/entities/note.rs entities::note",
                "crates/core/src/app.rs app",
                "tools/loose.rs ",
            ]
        );
        assert_eq!(found.problems, []);
    }

    #[test]
    fn skips_listed_files_that_are_gone() {
        let tree = Tree::new(&[]);
        let found = Collector::new(tree.root.clone()).collect(&files(&["gone.ts", "gone.rs"]));
        assert_eq!((found.edges, found.problems), (Vec::new(), Vec::new()));
    }

    #[test]
    fn reports_files_that_it_cannot_read() {
        let tree = Tree::new(&[("ok.ts", ""), ("folder.ts/ok.ts", "")]);
        std::fs::write(tree.root.join("bad.ts"), [0xff, 0xfe])
            .expect("the fixture file is written");
        let found = Collector::new(tree.root.clone()).collect(&files(&[
            "ok.ts",
            "folder.ts",
            "folder.ts/ok.ts",
            "bad.ts",
        ]));
        assert_eq!(
            places(&found.problems),
            ["utf8 bad.ts:1", "unreadable folder.ts:1"]
        );
    }

    #[test]
    fn reports_every_file_that_does_not_parse_once() {
        let found = collect(&[
            ("kit/Cargo.toml", "[package]\nname =\n"),
            ("kit/src/a.rs", "pub fn run() {}\n"),
            ("kit/src/lib.rs", "use crate::a::run;\n"),
            ("kit/src/open.rs", "\nfn open() {\n"),
            ("src/a.ts", "import \"./c.ts\";\n"),
            ("src/b.ts", "import \"./c.ts\";\n"),
            ("src/c.ts", "\nconst = ;\n"),
            ("tsconfig.json", "{\n"),
        ]);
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
            shown(&found.edges),
            [
                "kit/src/lib.rs:1:5 a::run @ kit/src/a.rs",
                "src/a.ts:1:8 src/c.ts",
                "src/b.ts:1:8 src/c.ts",
            ]
        );
    }
}
