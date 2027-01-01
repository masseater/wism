mod listed;
mod package;
mod reader;
mod requests;
mod resolve;
#[cfg(test)]
mod spec;
mod statements;
mod symbols;

pub use listed::Listed;
pub use reader::{Reading, ScriptReader};
pub use resolve::Scripts;

const EXTENSIONS: [&str; 8] = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];

#[must_use]
pub fn reads(path: &str) -> bool {
    let extension = std::path::Path::new(path).extension();
    let is_script = extension.is_some_and(|extension| {
        EXTENSIONS
            .iter()
            .any(|known| extension.eq_ignore_ascii_case(known))
    });
    is_script || package::is_package(path)
}
