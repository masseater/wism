mod files;

use wism_fixture::{Checkout, names, shown};

use crate::collect::collect;

#[derive(Debug, Default, PartialEq, Eq)]
struct Graph {
    edges: Vec<String>,
    modules: Vec<String>,
    problems: Vec<String>,
}

fn graph(entries: &[(&str, &str)]) -> Graph {
    let files = names(entries);
    let collected = collect(Checkout::new(entries).root(), &files);
    let (modules, problems) = (collected.modules.iter(), collected.problems.iter());
    Graph {
        edges: shown(&files, &collected.edges),
        modules: modules
            .map(|module| format!("{} {}", files[module.file.index()], module.path))
            .collect(),
        problems: problems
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

fn modules(entries: &[(&str, &str)]) -> Vec<String> {
    let found = graph(entries);
    assert_eq!(found.problems, [""; 0]);
    found.modules
}
