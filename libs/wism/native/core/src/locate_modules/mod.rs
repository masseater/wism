#[cfg(test)]
mod fixture;
mod manifest;
mod tree;

#[cfg(test)]
pub use fixture::sources_and_packages;
pub use manifest::Package;
pub use tree::{RustSource, Tree};
