mod resolving;
mod scripts;

use std::path::Path;

use crate::{Scripts, reads};
use wism_fixture::{Checkout, names, shown, sources};
use wism_graph::Problem;

fn read_at(root: &Path, entries: &[(&str, &str)]) -> (Vec<String>, Vec<Problem>) {
    let scripts = Scripts::new(root);
    let mut reader = scripts.reader();
    let (mut edges, mut problems) = (Vec::new(), Vec::new());
    for source in sources(entries) {
        if reads(source.path()) {
            let read = reader.read(&source);
            edges.extend(read.edges);
            problems.extend(read.problems);
        }
    }
    (shown(&names(entries), &edges), problems)
}

fn problems(entries: &[(&str, &str)]) -> Vec<Problem> {
    read_at(Checkout::new(entries).root(), entries).1
}

fn edges_at(root: &Path, entries: &[(&str, &str)]) -> Vec<String> {
    let (edges, problems) = read_at(root, entries);
    assert_eq!(problems, []);
    edges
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
