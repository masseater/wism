use crate::read_rust::read;
use crate::text::parent;

use super::{Package, RustSource};

#[must_use]
pub fn sources_and_packages(entries: &[(&str, &str)]) -> (Vec<RustSource>, Vec<Package>) {
    let (packages, sources): (Vec<_>, Vec<_>) = entries
        .iter()
        .partition(|(path, _)| path.ends_with("Cargo.toml"));
    (
        sources
            .into_iter()
            .map(|(path, text)| RustSource {
                path: (*path).to_owned(),
                read: read(text).expect("the source parses"),
            })
            .collect(),
        packages
            .into_iter()
            .map(|(path, text)| Package::read(parent(path), text).expect("the manifest parses"))
            .collect(),
    )
}
