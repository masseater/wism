mod attributes;
mod files;
mod macros;
mod modules;
mod packages;
mod paths;
mod scripts;

use std::path::Path;

use crate::fixture::{Tree, shown};
use crate::import::Collected;

#[derive(Debug, Default, PartialEq, Eq)]
struct Graph {
    edges: Vec<String>,
    modules: Vec<String>,
    problems: Vec<String>,
}

fn printed(files: &[String], collected: &Collected) -> Graph {
    Graph {
        edges: shown(files, &collected.edges),
        modules: collected
            .modules
            .iter()
            .map(|module| format!("{} {}", files[module.file], module.path))
            .collect(),
        problems: collected
            .problems
            .iter()
            .map(|problem| {
                let at = problem.at;
                format!(
                    "{} {}:{}:{} {}",
                    problem.rule, problem.path, at.line, at.column, problem.message
                )
            })
            .collect(),
    }
}

fn graph_at(root: &Path, files: &[String]) -> Graph {
    printed(files, &super::collect(root, files))
}

fn graph(entries: &[(&str, &str)]) -> Graph {
    graph_at(&Tree::new(entries).root, &Tree::names(entries))
}

fn edges(entries: &[(&str, &str)]) -> Vec<String> {
    let found = graph(entries);
    assert_eq!(found.problems, [""; 0]);
    found.edges
}

fn modules(entries: &[(&str, &str)]) -> Vec<String> {
    let found = graph(entries);
    assert_eq!(found.problems, [""; 0]);
    found.modules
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
