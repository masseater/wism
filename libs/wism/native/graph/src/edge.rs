use crate::position::Position;
use crate::source::FileId;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    File(String),
    Module { path: String, file: Option<FileId> },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edge {
    pub from: FileId,
    pub specifier: String,
    pub target: Target,
    pub at: Position,
    pub wildcard: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileModule {
    pub file: FileId,
    pub path: String,
}
