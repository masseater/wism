use std::collections::HashMap;

use crate::text::Position;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Written {
    pub scope: usize,
    pub path: Vec<String>,
    pub specifier: String,
    pub at: Position,
}

#[derive(Debug)]
pub struct Import {
    pub written: Written,
    pub public: bool,
    pub glob: bool,
}

#[derive(Debug)]
pub struct Mention {
    pub written: Written,
    pub may_end_in_module: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Name {
    Import(usize),
    Root,
    Outside,
    Type,
    Value,
}

#[derive(Debug, PartialEq, Eq)]
pub struct ChildFile {
    pub name: String,
    pub places: Vec<String>,
    pub is_placed: bool,
    pub is_private: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ScopeKind {
    File,
    Inline {
        name: String,
        place: Option<String>,
        is_private: bool,
    },
    Block,
}

#[derive(Debug)]
pub struct Scope {
    pub kind: ScopeKind,
    pub parent: usize,
    pub names: HashMap<String, Vec<Name>>,
    pub globs: Vec<usize>,
    pub files: Vec<ChildFile>,
}

impl Scope {
    pub fn new(kind: ScopeKind, parent: usize) -> Self {
        Self {
            kind,
            parent,
            names: HashMap::new(),
            globs: Vec::new(),
            files: Vec::new(),
        }
    }
}

#[derive(Debug)]
pub struct RustFile {
    pub scopes: Vec<Scope>,
    pub imports: Vec<Import>,
    pub mentions: Vec<Mention>,
}
