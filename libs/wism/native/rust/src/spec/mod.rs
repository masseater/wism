mod any_crate;
mod attributes;
mod declarations;
mod imports;
mod macros;
mod modules;
mod packages;
mod paths;

use wism_fixture::{names, shown, sources};

struct Graph {
    edges: Vec<String>,
    modules: Vec<String>,
}

fn graph(entries: &[(&str, &str)]) -> Graph {
    let files = names(entries);
    let read = crate::read(&sources(entries));
    assert_eq!(read.problems, []);
    let modules = read.modules.iter();
    Graph {
        edges: shown(&files, &read.edges),
        modules: modules
            .map(|module| format!("{} {}", files[module.file.index()], module.path))
            .collect(),
    }
}

fn edges(entries: &[(&str, &str)]) -> Vec<String> {
    graph(entries).edges
}

fn modules(entries: &[(&str, &str)]) -> Vec<String> {
    graph(entries).modules
}

const USER: &str = "src/user.rs";

fn from_user(text: &str) -> Vec<String> {
    edges(&[
        ("Cargo.toml", ""),
        ("src/lib.rs", "mod a;\nmod b;\nmod user;\n"),
        (
            "src/a.rs",
            "pub mod run;\npub fn run() {}\npub enum K { A }\n",
        ),
        ("src/a/run.rs", ""),
        ("src/b.rs", "pub mod run;\n"),
        ("src/b/run.rs", ""),
        (USER, text),
    ])
    .iter()
    .filter_map(|edge| Some(edge.strip_prefix(USER)?.strip_prefix(':')?.to_owned()))
    .collect()
}

fn assert_user(cases: &[(&str, &[&str])]) {
    for (text, expected) in cases {
        assert_eq!(from_user(text), *expected, "{text}");
    }
}
