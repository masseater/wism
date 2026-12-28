use crate::read_rust::read;
use crate::text::parent;

use super::{Package, RustSource};

#[must_use]
pub fn sources_and_packages<'t>(
    entries: &[(&'t str, &'t str)],
) -> (Vec<RustSource<'t>>, Vec<Package>) {
    let mut sources = Vec::new();
    let mut packages = Vec::new();
    for (index, (path, text)) in entries.iter().enumerate() {
        if path.ends_with("Cargo.toml") {
            packages.push(Package::read(parent(path), text).expect("the manifest parses"));
        } else {
            sources.push(RustSource {
                index,
                path,
                text,
                read: read(text).expect("the source parses"),
            });
        }
    }
    (sources, packages)
}
