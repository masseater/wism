mod collect;
mod collect_imports;
#[cfg(test)]
mod fixture;
mod import;
mod locate_modules;
mod read_rust;
mod read_script;
mod resolve_paths;
#[cfg(test)]
mod same_graph;
mod text;
mod transfer;

pub use collect::{Collector, graph};
pub use import::{Edge, Target};
pub use transfer::encode;

pub mod parts {
    pub use crate::collect_imports::Scripts;
    pub use crate::import::Problem;
    pub use crate::text::Position;

    #[must_use]
    pub fn refused_manifest(text: &str) -> Option<(usize, String)> {
        let refused = crate::locate_modules::Package::read("", text).err()?;
        Some((refused.offset, refused.reason))
    }

    #[must_use]
    pub fn refused_rust(text: &str) -> Option<(usize, String)> {
        crate::read_rust::parse(text).err()
    }
}
