use std::borrow::Cow;
use std::ops::Range;

use super::tokens::narrowed;
use super::visibility::Visibility;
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct ItemId(usize);

impl ItemId {
    pub const fn index(self) -> usize {
        self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemKind {
    Constant,
    Macro,
    Other,
}

#[derive(Debug)]
pub struct Item<'t> {
    pub name: Option<&'t str>,
    pub kind: ItemKind,
    pub visibility: Visibility,
    pub is_test: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum UseKind {
    Name,
    Type,
    Macro,
    Pattern,
}

#[derive(Debug, Clone, Copy)]
pub struct Local<'t> {
    pub name: &'t str,
    pub is_value: bool,
}

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Use<'t> {
    pub item: ItemId,
    pub name: &'t str,
    pub kind: UseKind,
    pub scope: ScopeId,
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
    pub item: Option<ItemId>,
    pub is_test: bool,
    segments: Range<u32>,
}

#[derive(Debug, Clone, Copy)]
pub enum ImportKind<'t> {
    Named(Option<&'t str>),
    Glob,
}

#[derive(Clone, Copy)]
pub struct Usage {
    pub visibility: Visibility,
    pub is_bound: bool,
}

#[derive(Debug)]
pub struct Import<'t> {
    pub written: Written,
    pub visibility: Visibility,
    pub kind: ImportKind<'t>,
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
    pub visibility: Visibility,
    pub is_test: bool,
}

#[derive(Debug)]
pub enum ScopeKind<'t> {
    File,
    Inline {
        name: &'t str,
        candidates: Vec<Candidate<'t>>,
        visibility: Visibility,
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
    is_public: bool,
}

#[derive(Debug)]
pub struct RustFile<'t> {
    is_test: bool,
    items: Vec<Item<'t>>,
    named: Vec<(&'t str, ItemId)>,
    uses: Vec<Use<'t>>,
    scopes: Vec<Scope<'t>>,
    imports: Vec<Import<'t>>,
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
    pub const fn is_test(&self) -> bool {
        self.is_test
    }

    pub fn items(&self) -> &[Item<'t>] {
        &self.items
    }

    pub fn named(&self) -> &[(&'t str, ItemId)] {
        &self.named
    }

    pub fn items_named(&self, name: &str) -> impl Iterator<Item = (ItemId, &Item<'t>)> {
        equal_range(&self.named, name, |named| named.0)
            .iter()
            .map(|(_, item)| (*item, &self.items[item.0]))
    }

    pub fn uses(&self) -> &[Use<'t>] {
        &self.uses
    }

    pub fn hands_on(&self) -> bool {
        let mut imports = self.imports.iter();
        imports.any(|one| one.visibility.is_public() && !one.written.is_test)
    }

    pub fn item_around(&self, scope: ScopeId, name: Option<&str>) -> Option<ItemId> {
        let mut named = name;
        let mut at = scope;
        while at != ScopeId::FILE {
            let Scope { kind, outer } = &self.scopes[at.0];
            let ScopeKind::Inline { name, .. } = kind else {
                return None;
            };
            named = Some(name);
            at = *outer;
        }
        self.items_named(named?).next().map(|(item, _)| item)
    }

    pub fn public_names(&self, scope: ScopeId) -> impl Iterator<Item = &'t str> + '_ {
        equal_range(&self.bounds, scope, |bound| bound.scope)
            .iter()
            .filter(|bound| bound.is_public)
            .map(|bound| bound.name)
    }

    pub fn inner_scopes(&self) -> impl Iterator<Item = (ScopeId, &Scope<'t>)> {
        let scopes = self.scopes.iter().enumerate().skip(1);
        scopes.map(|(index, scope)| (ScopeId(index), scope))
    }

    pub fn imports(&self) -> impl Iterator<Item = (ImportId, &Import<'t>)> {
        let imports = self.imports.iter().enumerate();
        imports.map(|(index, import)| (ImportId(index), import))
    }

    pub const fn import_count(&self) -> usize {
        self.imports.len()
    }

    pub fn import(&self, import: ImportId) -> &Import<'t> {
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
    ) -> impl Iterator<Item = (Meaning<ImportId>, bool)> + '_ {
        let key = (scope, name);
        equal_range(&self.bounds, key, |bound| (bound.scope, bound.name))
            .iter()
            .map(|bound| (bound.meaning, bound.is_public))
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
            .chain(self.children.iter_mut().map(|child| &mut child.scope))
            .chain(self.uses.iter_mut().map(|one| &mut one.scope));
        for scope in scopes {
            *scope = moved[scope.0];
        }
    }

    fn index_items(&mut self) {
        let items = self.items.iter().enumerate();
        self.named = items
            .filter(|(_, item)| !item.is_test)
            .filter_map(|(index, item)| Some((item.name?, ItemId(index))))
            .collect();
        self.named.sort_unstable();
    }

    fn keep_uses(&mut self) {
        let hands_on = self.hands_on();
        let Self {
            items,
            named,
            uses,
            scopes,
            bounds,
            globs,
            ..
        } = self;
        let items = items
            .iter()
            .filter(|item| item.visibility.is_public() && !item.is_test);
        if items.count() < 2 && !hands_on {
            uses.clear();
            return;
        }
        let is_bound = |scope: ScopeId, name: &str| {
            let key = (scope, name);
            bounds
                .binary_search_by_key(&key, |bound| (bound.scope, bound.name))
                .is_ok()
        };
        uses.retain(|one| {
            let mut at = one.scope;
            while at != ScopeId::FILE && !is_bound(at, one.name) {
                at = scopes[at.0].outer;
            }
            hands_on && !globs.is_empty()
                || is_bound(at, one.name)
                || named
                    .binary_search_by_key(&one.name, |named| named.0)
                    .is_ok()
        });
        uses.sort_unstable();
        uses.dedup();
    }

    fn segments(&self, written: &Written) -> &[&'t str] {
        &self.segments[written.segments.start as usize..written.segments.end as usize]
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Place {
    pub item: Option<ItemId>,
    pub is_test: bool,
}

pub struct Draft<'t> {
    pub place: Place,
    pub locals: Vec<Local<'t>>,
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
    pub fn new(is_test: bool) -> Self {
        Self {
            place: Place::default(),
            locals: Vec::new(),
            file: RustFile {
                is_test,
                items: Vec::new(),
                named: Vec::new(),
                uses: Vec::new(),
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
        file.index_items();
        file.keep_uses();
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

    pub fn starts_item(&self) -> bool {
        let is_call = |item: ItemId| self.file.items[item.0].name.is_none();
        self.scope == ScopeId::FILE && self.place.item.is_none_or(is_call)
    }

    pub fn add_item(&mut self, kind: ItemKind, visibility: Visibility) {
        self.place.item = Some(ItemId(self.file.items.len()));
        self.file.items.push(Item {
            name: None,
            kind,
            visibility,
            is_test: self.place.is_test,
        });
    }

    pub fn name_item(&mut self, name: &'t str, visibility: Visibility) {
        if let Some(item) = self.place.item.map(|item| &mut self.file.items[item.0]) {
            item.name = Some(plain(name));
            item.visibility = item.visibility.max(visibility);
        }
    }

    pub fn use_name(&mut self, name: &'t str, kind: UseKind) {
        let Place { item, is_test } = self.place;
        let is_local = match kind {
            UseKind::Name => self.locals.iter().any(|local| local.name == name),
            UseKind::Type => self.hides_types(name),
            UseKind::Macro | UseKind::Pattern => false,
        };
        if let Some(item) = item.filter(|_| !is_test && !is_local) {
            self.file.uses.push(Use {
                item,
                name: plain(name),
                kind,
                scope: self.scope,
            });
        }
    }

    fn hides_types(&self, name: &str) -> bool {
        let mut types = self.locals.iter().filter(|local| !local.is_value);
        types.any(|local| local.name == name)
    }

    pub fn mention(&mut self, path: Path<impl IntoIterator<Item = &'t str>>, end: End) {
        let mut written = self.write(path);
        let first = self.file.segments(&written).first();
        if first.is_some_and(|name| self.hides_types(name)) {
            written.item = None;
        }
        self.file.mentions.push(Mention { written, end });
    }

    pub fn import(
        &mut self,
        path: Path<impl IntoIterator<Item = &'t str>>,
        usage: Usage,
        kind: ImportKind<'t>,
    ) -> ImportId {
        let written = self.write(path);
        self.file.imports.push(Import {
            written,
            visibility: usage.visibility,
            kind,
        });
        ImportId(self.file.imports.len() - 1)
    }

    pub fn bind(&mut self, name: &'t str, meaning: Meaning<ImportId>, is_public: bool) {
        self.holds_names[self.scope.0] = true;
        self.file.bounds.push(Bound {
            scope: self.scope,
            name: plain(name),
            meaning,
            is_public,
        });
    }

    pub fn bind_glob(&mut self, import: ImportId) {
        self.holds_names[self.scope.0] = true;
        self.file.globs.push((self.scope, import));
    }

    pub fn declare(
        &mut self,
        name: &'t str,
        candidates: Vec<Candidate<'t>>,
        visibility: Visibility,
    ) {
        self.holds_names[self.scope.0] = true;
        self.file.children.push(ChildFile {
            scope: self.scope,
            name: plain(name),
            candidates,
            visibility,
            is_test: self.place.is_test,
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
            item: self.place.item,
            is_test: self.place.is_test,
            segments: narrowed(start)..narrowed(self.file.segments.len()),
        }
    }
}
