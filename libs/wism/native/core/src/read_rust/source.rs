use std::borrow::Cow;
use std::ops::Range;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Written {
    pub scope: usize,
    pub segments: Range<u32>,
    pub is_rooted: bool,
    pub offset: usize,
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
    pub may_end_in_module: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Meaning {
    Import(usize),
    Root,
    Outside,
    Type,
    Value,
}

#[derive(Debug, Clone, Copy)]
pub struct Bound<'t> {
    pub scope: usize,
    pub name: &'t str,
    pub meaning: Meaning,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Places<'t> {
    pub written: Vec<Cow<'t, str>>,
    pub is_certain: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub struct ChildFile<'t> {
    pub scope: usize,
    pub name: &'t str,
    pub places: Places<'t>,
    pub is_private: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ScopeKind<'t> {
    File,
    Inline {
        name: &'t str,
        places: Places<'t>,
        is_private: bool,
    },
    Block,
}

#[derive(Debug)]
pub struct Scope<'t> {
    pub kind: ScopeKind<'t>,
    pub parent: usize,
}

#[derive(Debug)]
pub struct RustFile<'t> {
    pub scopes: Vec<Scope<'t>>,
    pub imports: Vec<Import>,
    pub mentions: Vec<Mention>,
    pub children: Vec<ChildFile<'t>>,
    segments: Vec<&'t str>,
    bounds: Vec<Bound<'t>>,
    globs: Vec<(usize, usize)>,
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
    pub fn new() -> Self {
        Self {
            scopes: vec![Scope {
                kind: ScopeKind::File,
                parent: 0,
            }],
            imports: Vec::new(),
            mentions: Vec::new(),
            children: Vec::new(),
            segments: Vec::new(),
            bounds: Vec::new(),
            globs: Vec::new(),
        }
    }

    pub fn segments(&self, written: &Written) -> &[&'t str] {
        &self.segments[written.segments.start as usize..written.segments.end as usize]
    }

    pub fn bounds(&self, scope: usize, name: &str) -> &[Bound<'t>] {
        equal_range(&self.bounds, (scope, name), |bound| {
            (bound.scope, bound.name)
        })
    }

    pub fn globs(&self, scope: usize) -> impl Iterator<Item = usize> + '_ {
        equal_range(&self.globs, scope, |glob| glob.0)
            .iter()
            .map(|glob| glob.1)
    }

    pub fn write(&mut self, segments: &[&'t str]) -> Range<u32> {
        let start = self.segments.len() as u32;
        self.segments.extend_from_slice(segments);
        start..self.segments.len() as u32
    }

    pub fn bind(&mut self, scope: usize, name: &'t str, meaning: Meaning) {
        let name = plain(name);
        self.bounds.push(Bound {
            scope,
            name,
            meaning,
        });
    }

    pub fn bind_glob(&mut self, scope: usize, import: usize) {
        self.globs.push((scope, import));
    }

    pub fn end(mut self, is_kept: &[bool]) -> Self {
        self.drop_scopes(is_kept);
        self.bounds.sort_by_key(|bound| (bound.scope, bound.name));
        self.globs.sort_unstable();
        self.children.sort_by_key(|child| child.scope);
        self
    }

    fn drop_scopes(&mut self, is_kept: &[bool]) {
        let mut moved: Vec<usize> = Vec::with_capacity(self.scopes.len());
        let mut count = 0;
        for (scope, is_kept) in self.scopes.iter_mut().zip(is_kept) {
            scope.parent = moved.get(scope.parent).copied().unwrap_or(0);
            moved.push(if *is_kept { count } else { scope.parent });
            count += usize::from(*is_kept);
        }
        let mut kept = is_kept.iter();
        self.scopes
            .retain(|_| kept.next().is_some_and(|is_kept| *is_kept));
        let written = self
            .imports
            .iter_mut()
            .map(|import| &mut import.written)
            .chain(self.mentions.iter_mut().map(|mention| &mut mention.written));
        let scopes = written
            .map(|written| &mut written.scope)
            .chain(self.bounds.iter_mut().map(|bound| &mut bound.scope))
            .chain(self.globs.iter_mut().map(|glob| &mut glob.0))
            .chain(self.children.iter_mut().map(|child| &mut child.scope));
        for scope in scopes {
            *scope = moved[*scope];
        }
    }
}
