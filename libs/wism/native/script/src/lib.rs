mod reader;
mod requests;
mod resolve;
#[cfg(test)]
mod spec;
mod statements;
mod symbols;

pub use reader::{Reading, ScriptReader};
pub use resolve::Scripts;

const EXTENSIONS: [&str; 8] = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];

#[must_use]
pub fn reads(path: &str) -> bool {
    let extension = std::path::Path::new(path).extension();
    extension.is_some_and(|extension| {
        EXTENSIONS
            .iter()
            .any(|known| extension.eq_ignore_ascii_case(known))
    })
}
