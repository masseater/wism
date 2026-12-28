#[cfg(blood)]
#[expect(unsafe_code, reason = "Blood calls these functions through the C ABI")]
mod host;

#[cfg(blood)]
pub use host::graph;

#[cfg(not(blood))]
#[must_use]
pub const fn graph(_root: &std::path::Path, _files: &[String]) -> Option<Vec<u32>> {
    None
}
