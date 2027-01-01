use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use wism_graph::{Edge, FileId, Source, Target};

pub struct Checkout {
    root: PathBuf,
}

impl Checkout {
    #[must_use]
    pub fn new(entries: &[(&str, &str)]) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!("wism-{}-{id}", std::process::id()));
        for (name, text) in entries {
            let file = root.join(name);
            std::fs::create_dir_all(file.parent().expect("a file has a parent"))
                .expect("the folder is made");
            std::fs::write(file, text).expect("the file is written");
        }
        Self { root }
    }

    #[must_use]
    pub fn root(&self) -> &Path {
        &self.root
    }
}

impl Drop for Checkout {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

#[must_use]
pub fn names(entries: &[(&str, &str)]) -> Vec<String> {
    entries.iter().map(|(name, _)| (*name).to_owned()).collect()
}

#[must_use]
pub fn sources(entries: &[(&str, &str)]) -> Vec<Source> {
    entries
        .iter()
        .enumerate()
        .map(|(index, (path, text))| Source::new(FileId::new(index), *path, *text))
        .collect()
}

#[must_use]
pub fn shown(files: &[String], edges: &[Edge]) -> Vec<String> {
    edges
        .iter()
        .map(|edge| {
            let target = match &edge.target {
                Target::File(path) => path.clone(),
                Target::Module { path, file } => format!(
                    "{path} @ {}",
                    file.map_or("nowhere", |file| files[file.index()].as_str())
                ),
            };
            let wildcard = if edge.wildcard { " *" } else { "" };
            let (from, at) = (&files[edge.from.index()], edge.at);
            format!("{from}:{}:{} {target}{wildcard}", at.line, at.column)
        })
        .collect()
}
