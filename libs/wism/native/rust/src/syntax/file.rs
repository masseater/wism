use std::borrow::Cow;
use std::ops::Range;

use crate::path::SEPARATOR;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct ScopeId(usize);

impl ScopeId {
    pub const FILE: Self = Self(0);

    pub const fn index(self) -> usize {
        self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct ImportId(usize);

impl ImportId {
    pub const fn index(self) -> usize {
        self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lead {
    Global,
    Crate,
    Own,
    Super,
    Name,
}

impl Lead {
    const fn words(self) -> usize {
        match self {
            Self::Crate | Self::Own | Self::Super => 1,
            Self::Global | Self::Name => 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    Item,
    Anything,
}

#[derive(Debug)]
pub struct Written {
    pub scope: ScopeId,
    pub lead: Lead,
    pub offset: usize,
    segments: Range<u32>,
}

#[derive(Debug)]
pub struct Import {
    pub written: Written,
    pub is_public: bool,
    pub is_glob: bool,
}

#[derive(Debug)]
pub struct Mention {
    pub written: Written,
    pub end: End,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Meaning<I> {
    Import(I),
    Root,
    Outside,
    Type,
    Value,
}

impl<I> Meaning<I> {
    pub fn at<S>(self, site: impl FnOnce(I) -> S) -> Meaning<S> {
        match self {
            Self::Import(import) => Meaning::Import(site(import)),
            Self::Root => Meaning::Root,
            Self::Outside => Meaning::Outside,
            Self::Type => Meaning::Type,
            Self::Value => Meaning::Value,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Candidate<'t> {
    Path(Cow<'t, str>),
    ByName,
}

#[derive(Debug)]
pub struct ChildFile<'t> {
    pub scope: ScopeId,
    pub name: &'t str,
    pub candidates: Vec<Candidate<'t>>,
    pub is_private: bool,
}

#[derive(Debug)]
pub enum ScopeKind<'t> {
    File,
    Inline {
        name: &'t str,
        candidates: Vec<Candidate<'t>>,
        is_private: bool,
    },
    Block,
}

#[derive(Debug)]
pub struct Scope<'t> {
    pub kind: ScopeKind<'t>,
    pub outer: ScopeId,
}

#[derive(Debug)]
struct Bound<'t> {
    scope: ScopeId,
    name: &'t str,
    meaning: Meaning<ImportId>,
}

#[derive(Debug)]
pub struct RustFile<'t> {
    scopes: Vec<Scope<'t>>,
    imports: Vec<Import>,
    mentions: Vec<Mention>,
    children: Vec<ChildFile<'t>>,
    segments: Vec<&'t str>,
    bounds: Vec<Bound<'t>>,
    globs: Vec<(ScopeId, ImportId)>,
}

const RAW: &str = "r#";

pub fn plain(name: &str) -> &str {
    name.strip_prefix(RAW).unwrap_or(name)
}

fn equal_range<T, K: Ord + Copy>(sorted: &[T], key: K, key_of: impl Fn(&T) -> K) -> &[T] {
    let start = sorted.partition_point(|one| key_of(one) < key);
    let len = sorted[start..].partition_point(|one| key_of(one) == key);
    &sorted[start..start + len]
}

impl<'t> RustFile<'t> {
    pub fn inner_scopes(&self) -> impl Iterator<Item = (ScopeId, &Scope<'t>)> {
        let scopes = self.scopes.iter().enumerate().skip(1);
        scopes.map(|(index, scope)| (ScopeId(index), scope))
    }

    pub fn imports(&self) -> impl Iterator<Item = (ImportId, &Import)> {
        let imports = self.imports.iter().enumerate();
        imports.map(|(index, import)| (ImportId(index), import))
    }

    pub const fn import_count(&self) -> usize {
        self.imports.len()
    }

    pub fn import(&self, import: ImportId) -> &Import {
        &self.imports[import.0]
    }

    pub fn mentions(&self) -> &[Mention] {
        &self.mentions
    }

    pub fn children(&self) -> &[ChildFile<'t>] {
        &self.children
    }

    pub fn meanings(
        &self,
        scope: ScopeId,
        name: &str,
    ) -> impl Iterator<Item = Meaning<ImportId>> + '_ {
        let key = (scope, name);
        equal_range(&self.bounds, key, |bound| (bound.scope, bound.name))
            .iter()
            .map(|bound| bound.meaning)
    }

    pub fn globs(&self, scope: ScopeId) -> impl Iterator<Item = ImportId> + '_ {
        equal_range(&self.globs, scope, |glob| glob.0)
            .iter()
            .map(|glob| glob.1)
    }

    pub fn names(&self, written: &Written) -> impl ExactSizeIterator<Item = &'t str> + '_ {
        self.segments(written)
            .iter()
            .skip(written.lead.words())
            .map(|name| plain(name))
    }

    pub fn specifier(&self, written: &Written) -> String {
        let names = self.segments(written).join(SEPARATOR);
        if written.lead == Lead::Global {
            format!("{SEPARATOR}{names}")
        } else {
            names
        }
    }

    fn keep_scopes(&mut self, is_kept: &[bool]) {
        let mut moved: Vec<ScopeId> = Vec::with_capacity(is_kept.len());
        let mut kept = Vec::with_capacity(is_kept.len());
        for (mut scope, is_kept) in std::mem::take(&mut self.scopes).into_iter().zip(is_kept) {
            scope.outer = moved.get(scope.outer.0).copied().unwrap_or(ScopeId::FILE);
            if *is_kept {
                moved.push(ScopeId(kept.len()));
                kept.push(scope);
            } else {
                moved.push(scope.outer);
            }
        }
        self.scopes = kept;
        let imports = self.imports.iter_mut().map(|one| &mut one.written.scope);
        let mentions = self.mentions.iter_mut().map(|one| &mut one.written.scope);
        let scopes = imports
            .chain(mentions)
            .chain(self.bounds.iter_mut().map(|bound| &mut bound.scope))
            .chain(self.globs.iter_mut().map(|glob| &mut glob.0))
            .chain(self.children.iter_mut().map(|child| &mut child.scope));
        for scope in scopes {
            *scope = moved[scope.0];
        }
    }

    fn segments(&self, written: &Written) -> &[&'t str] {
        &self.segments[written.segments.start as usize..written.segments.end as usize]
    }
}

pub struct Draft<'t> {
    file: RustFile<'t>,
    scope: ScopeId,
    holds_names: Vec<bool>,
}

#[derive(Clone, Copy)]
pub struct Path<I> {
    pub is_global: bool,
    pub names: I,
    pub offset: usize,
}

impl<'t> Draft<'t> {
    pub fn new() -> Self {
        Self {
            file: RustFile {
                scopes: vec![Scope {
                    kind: ScopeKind::File,
                    outer: ScopeId::FILE,
                }],
                imports: Vec::new(),
                mentions: Vec::new(),
                children: Vec::new(),
                segments: Vec::new(),
                bounds: Vec::new(),
                globs: Vec::new(),
            },
            scope: ScopeId::FILE,
            holds_names: vec![true],
        }
    }

    pub fn finish(self) -> RustFile<'t> {
        let mut file = self.file;
        file.keep_scopes(&self.holds_names);
        file.bounds.sort_by_key(|bound| (bound.scope, bound.name));
        file.globs.sort_unstable();
        file.children.sort_by_key(|child| child.scope);
        file
    }

    pub fn enter(&mut self, kind: ScopeKind<'t>) -> ScopeId {
        let outer = self.scope;
        let is_module = !matches!(kind, ScopeKind::Block);
        self.holds_names[outer.0] |= is_module;
        self.holds_names.push(is_module);
        self.scope = ScopeId(self.file.scopes.len());
        self.file.scopes.push(Scope { kind, outer });
        outer
    }

    pub const fn leave(&mut self, outer: ScopeId) {
        self.scope = outer;
    }

    pub fn mention(&mut self, path: Path<impl IntoIterator<Item = &'t str>>, end: End) {
        let written = self.write(path);
        self.file.mentions.push(Mention { written, end });
    }

    pub fn import(
        &mut self,
        path: Path<impl IntoIterator<Item = &'t str>>,
        is_public: bool,
        is_glob: bool,
    ) -> ImportId {
        let written = self.write(path);
        self.file.imports.push(Import {
            written,
            is_public,
            is_glob,
        });
        ImportId(self.file.imports.len() - 1)
    }

    pub fn bind(&mut self, name: &'t str, meaning: Meaning<ImportId>) {
        self.holds_names[self.scope.0] = true;
        self.file.bounds.push(Bound {
            scope: self.scope,
            name: plain(name),
            meaning,
        });
    }

    pub fn bind_glob(&mut self, import: ImportId) {
        self.holds_names[self.scope.0] = true;
        self.file.globs.push((self.scope, import));
    }

    pub fn declare(&mut self, name: &'t str, candidates: Vec<Candidate<'t>>, is_private: bool) {
        self.holds_names[self.scope.0] = true;
        self.file.children.push(ChildFile {
            scope: self.scope,
            name: plain(name),
            candidates,
            is_private,
        });
    }

    fn write(&mut self, path: Path<impl IntoIterator<Item = &'t str>>) -> Written {
        let start = self.file.segments.len();
        self.file.segments.extend(path.names);
        let lead = match self.file.segments.get(start) {
            _ if path.is_global => Lead::Global,
            Some(&"crate") => Lead::Crate,
            Some(&"self") => Lead::Own,
            Some(&"super") => Lead::Super,
            _ => Lead::Name,
        };
        Written {
            scope: self.scope,
            lead,
            offset: path.offset,
            segments: start as u32..self.file.segments.len() as u32,
        }
    }
}
