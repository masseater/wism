mod collect;
#[cfg(test)]
mod spec;
mod transfer;

use std::path::Path;

use tracing::info_span;

#[must_use]
pub fn graph(root: impl AsRef<Path>, files: impl AsRef<[String]>) -> Vec<u32> {
    let collected =
        info_span!("wism.read_graph").in_scope(|| collect::collect(root.as_ref(), files.as_ref()));
    info_span!("wism.encode", "wism.edges" = collected.edges.len())
        .in_scope(|| transfer::encode(&collected))
}
