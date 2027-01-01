mod manifest;
mod modules;
mod path;
mod paths;
#[cfg(test)]
mod spec;
mod syntax;

use rayon::prelude::*;
use tracing::info_span;
use wism_graph::{Edge, FileModule, Problem, Source};

use manifest::Package;
use modules::{CodeFile, Modules};

const MANIFEST: &str = "Cargo.toml";

#[derive(Debug, Default)]
pub struct Reading {
    pub edges: Vec<Edge>,
    pub modules: Vec<FileModule>,
    pub problems: Vec<Problem>,
}

enum Parsed<'t> {
    Code(CodeFile<'t>),
    Package(Package),
    Nothing,
}

fn is_manifest(path: &str) -> bool {
    path.rsplit('/').next() == Some(MANIFEST)
}

#[must_use]
pub fn reads(path: &str) -> bool {
    let extension = std::path::Path::new(path).extension();
    extension.is_some_and(|extension| extension.eq_ignore_ascii_case("rs")) || is_manifest(path)
}

fn parsed(source: &Source) -> (Parsed<'_>, Option<Problem>) {
    if is_manifest(source.path()) {
        let (package, problem) = Package::read(source);
        return (Parsed::Package(package), problem);
    }
    match syntax::read(source) {
        Ok(code) => (Parsed::Code(CodeFile { source, code }), None),
        Err(problem) => (Parsed::Nothing, Some(problem)),
    }
}

#[must_use]
pub fn read(sources: &[Source]) -> Reading {
    let all: Vec<(Parsed<'_>, Option<Problem>)> =
        info_span!("wism.parse_rust", "wism.files" = sources.len())
            .in_scope(|| sources.par_iter().map(parsed).collect());
    let (mut files, mut packages, mut problems) = (Vec::new(), Vec::new(), Vec::new());
    for (parsed, problem) in all {
        match parsed {
            Parsed::Code(file) => files.push(file),
            Parsed::Package(package) => packages.push(package),
            Parsed::Nothing => {}
        }
        problems.extend(problem);
    }
    let _resolve = info_span!("wism.resolve_rust", "wism.files" = files.len()).entered();
    let modules = Modules::new(&files, &packages);
    Reading {
        edges: paths::edges(&modules, &files),
        modules: modules.of_files(),
        problems,
    }
}
