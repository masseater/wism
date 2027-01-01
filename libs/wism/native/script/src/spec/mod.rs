mod package;
mod resolving;
mod scripts;
mod symbols;

use std::path::Path;

use crate::{Listed, Scripts, reads};
use wism_fixture::{Checkout, names, shown, sources};
use wism_graph::{Problem, Reading};

fn read_at(root: &Path, entries: &[(&str, &str)]) -> Reading {
    let scripts = Scripts::new(root);
    let files = names(entries);
    let listed = Listed::new(&files);
    let mut reader = scripts.reader(&listed);
    let mut all = Reading::default();
    for source in sources(entries) {
        if reads(source.path()) {
            all.append(reader.read(&source));
        }
    }
    all
}

fn read(entries: &[(&str, &str)]) -> Reading {
    let read = read_at(Checkout::new(entries).root(), entries);
    assert_eq!(read.problems, []);
    read
}

fn problems(entries: &[(&str, &str)]) -> Vec<Problem> {
    read_at(Checkout::new(entries).root(), entries).problems
}

fn edges_at(root: &Path, entries: &[(&str, &str)]) -> Vec<String> {
    let read = read_at(root, entries);
    assert_eq!(read.problems, []);
    shown(&names(entries), &read.edges)
}

fn edges(entries: &[(&str, &str)]) -> Vec<String> {
    edges_at(Checkout::new(entries).root(), entries)
}

fn targets(entries: &[(&str, &str)]) -> Vec<String> {
    edges(entries)
        .iter()
        .filter_map(|edge| Some(edge.split_once(' ')?.1.to_owned()))
        .collect()
}
