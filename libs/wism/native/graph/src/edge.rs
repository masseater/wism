use crate::position::Position;
use crate::source::FileId;

const EVERY: &str = "*";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    File(String),
    Module {
        crate_file: String,
        from: String,
        module: String,
        item: String,
        file: Option<FileId>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Name {
    pub name: String,
    pub exported: Option<String>,
}

impl Name {
    #[must_use]
    pub fn used(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            exported: None,
        }
    }

    #[must_use]
    pub fn exported(name: impl Into<String>, exported: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            exported: Some(exported.into()),
        }
    }

    #[must_use]
    pub fn every() -> Self {
        Self::used(EVERY)
    }

    #[must_use]
    pub fn every_exported() -> Self {
        Self::exported(EVERY, EVERY)
    }

    #[must_use]
    pub fn is_every(&self) -> bool {
        self.name == EVERY
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edge {
    pub from: FileId,
    pub specifier: String,
    pub target: Target,
    pub at: Position,
    pub names: Vec<Name>,
    pub is_test: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Export {
    pub file: FileId,
    pub name: String,
    pub component: usize,
}
