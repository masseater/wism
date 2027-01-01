use std::collections::BTreeSet;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use tracing::{Span, info_span};

use crate::collect_imports::{Nearby, Scripts};
use crate::import::{Collected, Edge, Problem};
use crate::locate_modules::{Package, RustSource, Tree};
use crate::read_rust::read;
use crate::resolve_paths::edges as edges_of;
use crate::text::{Positions, has_extension, parent, without_mark};
use crate::transfer::encode;

const SCRIPTS: [&str; 8] = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];
const RUST: [&str; 1] = ["rs"];
const MANIFEST: &str = "Cargo.toml";

#[derive(Clone, Copy)]
enum Kind {
    Script,
    Rust,
    Manifest,
}

enum Read {
    Whole(Collected),
    Rust(String),
    Package(Package, Option<Problem>),
}

fn kind_of(path: &str) -> Option<Kind> {
    if has_extension(path, &SCRIPTS) {
        Some(Kind::Script)
    } else if has_extension(path, &RUST) {
        Some(Kind::Rust)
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

fn read_package(path: &str, text: &str) -> Read {
    let dir = parent(path);
    match Package::read(dir, text) {
        Ok(package) => Read::Package(package, None),
        Err(unparsed) => {
            let at = Positions::new(text).position(unparsed.offset);
            let problem = Problem::syntax(path, at, unparsed.reason);
            Read::Package(Package::new(dir), Some(problem))
        }
    }
}

fn read_source<'t>(index: usize, path: &'t str, text: &'t str) -> Result<RustSource<'t>, Problem> {
    let text = without_mark(text);
    match read(text) {
        Ok(read) => Ok(RustSource {
            index,
            path,
            text,
            read,
        }),
        Err(unparsed) => {
            let at = Positions::new(text).position(unparsed.offset);
            Err(Problem::syntax(path, at, unparsed.reason))
        }
    }
}

struct Collector<'t> {
    root: &'t Path,
    scripts: Scripts,
}

impl Collector<'_> {
    fn read(&self, nearby: &mut Nearby, index: usize, path: &str) -> Option<Read> {
        let kind = kind_of(path)?;
        let _file = info_span!("wism.file", "code.file.path" = path).entered();
        let text = match std::fs::read_to_string(self.root.join(path)) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => return None,
            Err(error) => return Some(stopped(Problem::unreadable(path, &error))),
        };
        Some(match kind {
            Kind::Script => {
                let text = without_mark(&text);
                Read::Whole(self.scripts.read(nearby, index, path, text))
            }
            Kind::Rust => Read::Rust(text),
            Kind::Manifest => read_package(path, without_mark(&text)),
        })
    }
}

#[derive(Default)]
struct Loaded {
    edges: Vec<Vec<Edge>>,
    texts: Vec<(usize, String)>,
    packages: Vec<Package>,
    problems: BTreeSet<Problem>,
}

fn load(root: &Path, files: &[String]) -> Loaded {
    let collector = Collector {
        root,
        scripts: Scripts::new(root),
    };
    let parent = Span::current();
    let read: Vec<Option<Read>> = files
        .par_iter()
        .enumerate()
        .map_init(Nearby::default, |nearby, (index, path)| {
            parent.in_scope(|| collector.read(nearby, index, path))
        })
        .collect();
    rayon::spawn(move || drop(collector.scripts));
    let mut loaded = Loaded::default();
    for (index, one) in read.into_iter().enumerate() {
        let mut edges = Vec::new();
        match one {
            Some(Read::Whole(collected)) => {
                loaded.problems.extend(collected.problems);
                edges = collected.edges;
            }
            Some(Read::Rust(text)) => loaded.texts.push((index, text)),
            Some(Read::Package(package, problem)) => {
                loaded.packages.push(package);
                loaded.problems.extend(problem);
            }
            None => {}
        }
        loaded.edges.push(edges);
    }
    loaded
}

fn collect(root: &Path, files: &[String]) -> Collected {
    let Loaded {
        mut edges,
        texts,
        packages,
        mut problems,
    } = load(root, files);
    let parsed: Vec<Result<RustSource<'_>, Problem>> =
        info_span!("wism.parse_rust", "wism.files" = texts.len()).in_scope(|| {
            texts
                .par_iter()
                .map(|(index, text)| read_source(*index, &files[*index], text))
                .collect()
        });
    let mut sources = Vec::with_capacity(parsed.len());
    for one in parsed {
        match one {
            Ok(source) => sources.push(source),
            Err(problem) => {
                problems.insert(problem);
            }
        }
    }
    let _resolve = info_span!("wism.resolve_rust", "wism.files" = sources.len()).entered();
    let tree = Tree::new(&sources, &packages);
    for (source, found) in sources.iter().zip(edges_of(&tree, &sources)) {
        edges[source.index] = found;
    }
    Collected {
        edges: edges.into_iter().flatten().collect(),
        modules: tree.modules(),
        problems: problems.into_iter().collect(),
    }
}

pub struct Repository {
    pub root: PathBuf,
    pub files: Vec<String>,
}

impl Repository {
    #[must_use]
    pub fn graph(&self) -> Vec<u32> {
        let collected =
            info_span!("wism.collect_imports").in_scope(|| collect(&self.root, &self.files));
        info_span!("wism.encode", "wism.edges" = collected.edges.len())
            .in_scope(|| encode(&collected))
    }
}

#[cfg(test)]
mod spec;

#[cfg(test)]
mod tests {
    use super::collect;
    use crate::fixture::{Tree, files, shown};
    use crate::import::{Collected, Problem};

    fn collected(entries: &[(&str, &str)]) -> Collected {
        let tree = Tree::new(entries);
        collect(&tree.root, &Tree::names(entries))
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
                "import { run } from \"../../features/run-kit/index.ts\";\n",
            ),
            ("crates/core/src/app.rs", "use crate::entities;\n"),
            ("crates/core/Cargo.toml", ""),
            ("libs/kit/src/features/run-kit/index.ts", ""),
            ("notes.txt", "import \"./y.ts\";\n"),
            ("tools/loose.rs", "use crate::x::y;\n"),
        ];
        let paths = Tree::names(&entries);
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
        let modules: Vec<String> = found
            .modules
            .iter()
            .map(|module| format!("{} {}", paths[module.file], module.path))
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
        let found = collect(&tree.root, &files(&["gone.ts", "gone.rs"]));
        assert_eq!((found.edges, found.problems), (Vec::new(), Vec::new()));
    }

    #[test]
    fn reports_files_that_it_cannot_read() {
        let tree = Tree::new(&[("ok.ts", ""), ("folder.ts/ok.ts", "")]);
        std::fs::write(tree.root.join("bad.ts"), [0xff, 0xfe])
            .expect("the fixture file is written");
        let found = collect(
            &tree.root,
            &files(&["ok.ts", "folder.ts", "folder.ts/ok.ts", "bad.ts"]),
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
        let paths = Tree::names(&entries);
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
