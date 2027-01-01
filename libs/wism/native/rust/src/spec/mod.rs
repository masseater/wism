mod any_crate;
mod attributes;
mod declarations;
mod edges;
mod exports;
mod imports;
mod macros;
mod modules;
mod packages;
mod paths;
mod public;

use wism_fixture::{names, shown, sources};
use wism_graph::{FileId, Source, Target};

const PROBE: &str = "\nfn probe() { self::probe; }\n";

fn edges(entries: &[(&str, &str)]) -> Vec<String> {
    let read = crate::read(&sources(entries));
    assert_eq!(read.problems, []);
    shown(&names(entries), &read.edges)
}

fn modules(entries: &[(&str, &str)]) -> Vec<String> {
    let files = names(entries);
    let probed: Vec<Source> = entries
        .iter()
        .enumerate()
        .map(|(index, (path, text))| {
            let probe = if crate::is_manifest(path) { "" } else { PROBE };
            Source::new(FileId::new(index), *path, format!("{text}{probe}"))
        })
        .collect();
    let edges = crate::read(&probed).edges.into_iter();
    edges
        .filter(|edge| edge.specifier == "self::probe")
        .filter_map(|edge| match edge.target {
            Target::Module { module, .. } => Some(format!("{} {module}", files[edge.from.index()])),
            Target::File(_) => None,
        })
        .collect()
}

const USER: &str = "src/user.rs";

fn from_tree(text: &str) -> [(&str, &str); 7] {
    [
        ("Cargo.toml", ""),
        ("src/lib.rs", "mod a;\nmod b;\nmod user;\n"),
        (
            "src/a.rs",
            "pub mod run;\npub fn run() {}\npub enum K { A }\n",
        ),
        ("src/a/run.rs", ""),
        ("src/b.rs", "pub mod run;\npub const MOST: u8 = 1;\n"),
        ("src/b/run.rs", ""),
        (USER, text),
    ]
}

fn from_user(text: &str) -> Vec<String> {
    edges(&from_tree(text))
        .iter()
        .filter_map(|edge| Some(edge.strip_prefix(USER)?.strip_prefix(':')?.to_owned()))
        .collect()
}

fn assert_user(cases: &[(&str, &[&str])]) {
    for (text, expected) in cases {
        assert_eq!(from_user(text), *expected, "{text}");
    }
}
