use std::borrow::Cow;

use ra_ap_parser::SyntaxKind::{
    ATTR, CONST, ENUM, EXTERN_BLOCK, EXTERN_CRATE, FN, IDENT, IMPL, INNER_DOC_COMMENT, ITEM_LIST,
    MACRO_DEF, MACRO_RULES, MODULE, NAME, NAME_REF, OUTER_DOC_COMMENT, PATH, PATH_SEGMENT,
    PATH_TYPE, SOURCE_FILE, STATIC, STMT_LIST, STRING, STRUCT, TOKEN_TREE, TOMBSTONE, TRAIT,
    TYPE_ALIAS, TYPE_ANCHOR, UNION, USE, VISIBILITY,
};
use ra_ap_parser::{Output, Step, SyntaxKind, T};

use super::grammar::Unparsed;
use super::source::{ChildFile, Meaning, Mention, RustFile, Scope, ScopeKind, Written, plain};
use super::text_literal::value_of;
use super::tokens::Tokens;

struct Open {
    kind: SyntaxKind,
    outer: usize,
}

struct OpenPath {
    base: usize,
    start: usize,
    is_rooted: bool,
}

pub struct Reader<'r, 't> {
    pub tokens: &'r Tokens<'t>,
    pub file: RustFile<'t>,
    pub scope: usize,
    pub trail: Vec<&'t str>,
    is_kept: Vec<bool>,
}

struct Walk<S> {
    steps: S,
    at: usize,
    open: Vec<Open>,
    paths: Vec<OpenPath>,
    is_nested: bool,
    refused: Option<(usize, String)>,
}

const fn holds_items(kind: SyntaxKind) -> bool {
    matches!(kind, SOURCE_FILE | ITEM_LIST | STMT_LIST)
}

const fn is_item(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        CONST
            | ENUM
            | EXTERN_BLOCK
            | EXTERN_CRATE
            | FN
            | IMPL
            | MACRO_DEF
            | MACRO_RULES
            | MODULE
            | STATIC
            | STRUCT
            | TRAIT
            | TYPE_ALIAS
            | UNION
            | USE
    )
}

const fn meaning_of(kind: SyntaxKind) -> Option<Meaning> {
    match kind {
        ENUM | STRUCT | TRAIT | TYPE_ALIAS | UNION => Some(Meaning::Type),
        CONST | FN | STATIC => Some(Meaning::Value),
        _ => None,
    }
}

impl<'o, S: Iterator<Item = Step<'o>>> Walk<S> {
    fn skip(&mut self) {
        let mut depth = 1_usize;
        while depth > 0 {
            match self.steps.next() {
                Some(Step::Enter { .. }) => depth += 1,
                Some(Step::Exit) => depth -= 1,
                Some(Step::Token { n_input_tokens, .. }) => self.at += usize::from(n_input_tokens),
                Some(Step::FloatSplit { ends_in_dot }) => {
                    self.at += 1;
                    depth -= if ends_in_dot { 1 } else { 2 };
                }
                Some(Step::Error { msg }) => self.refuse(msg),
                None => return,
            }
        }
    }

    fn refuse(&mut self, reason: &str) {
        self.refused
            .get_or_insert_with(|| (self.at, reason.to_owned()));
    }

    fn root_path(&mut self) {
        if let Some(path) = self.paths.last_mut() {
            path.is_rooted = true;
        }
    }

    fn above(&self, count: usize) -> SyntaxKind {
        self.open
            .len()
            .checked_sub(count)
            .map_or(TOMBSTONE, |index| self.open[index].kind)
    }
}

impl<'r, 't> Reader<'r, 't> {
    pub fn new(tokens: &'r Tokens<'t>) -> Self {
        Self {
            tokens,
            file: RustFile::new(),
            scope: 0,
            trail: Vec::new(),
            is_kept: vec![true],
        }
    }

    pub fn end(self) -> RustFile<'t> {
        self.file.end(&self.is_kept)
    }

    fn enter_scope(&mut self, kind: ScopeKind<'t>) -> usize {
        let outer = self.scope;
        self.scope = self.file.scopes.len();
        self.is_kept.push(kind != ScopeKind::Block);
        self.file.scopes.push(Scope {
            kind,
            parent: outer,
        });
        outer
    }

    pub fn written(&mut self, base: usize, is_rooted: bool, start: usize) -> Written {
        Written {
            scope: self.scope,
            segments: self.file.write(&self.trail[base..]),
            is_rooted,
            offset: self.tokens.start(start),
        }
    }

    pub fn mention(&mut self, base: usize, is_rooted: bool, start: usize, may_end_in_module: bool) {
        let written = self.written(base, is_rooted, start);
        self.file.mentions.push(Mention {
            written,
            may_end_in_module,
        });
    }

    pub fn close_path(&mut self, base: usize, is_rooted: bool, start: usize) {
        if self.trail.len() > base + 1 {
            self.mention(base, is_rooted, start, false);
        }
        self.trail.truncate(base);
    }

    pub fn walk(&mut self, output: &Output, first: usize, is_nested: bool) -> Option<Unparsed> {
        let mut walk = Walk {
            steps: output.iter(),
            at: first,
            open: Vec::new(),
            paths: Vec::new(),
            is_nested,
            refused: None,
        };
        while let Some(step) = walk.steps.next() {
            match step {
                Step::Enter { kind } => self.open(&mut walk, kind),
                Step::Exit => self.close(&mut walk),
                Step::Token {
                    kind,
                    n_input_tokens,
                } => {
                    if kind == T![::] && walk.above(1) == PATH_SEGMENT {
                        walk.root_path();
                    } else if kind == T![as]
                        && let Some(anchor) = walk.open.last_mut()
                        && anchor.kind == TYPE_ANCHOR
                    {
                        anchor.outer = 1;
                    }
                    walk.at += usize::from(n_input_tokens);
                }
                Step::FloatSplit { ends_in_dot } => {
                    walk.at += 1;
                    self.close(&mut walk);
                    if !ends_in_dot {
                        self.close(&mut walk);
                    }
                }
                Step::Error { msg } => walk.refuse(msg),
            }
        }
        walk.refused.map(|(at, reason)| Unparsed {
            offset: self.tokens.start(at),
            reason,
        })
    }

    fn open<'o, S: Iterator<Item = Step<'o>>>(&mut self, walk: &mut Walk<S>, kind: SyntaxKind) {
        let parent = walk.above(1);
        let mut outer = 0;
        if is_item(kind) && holds_items(parent) {
            self.is_kept[self.scope] = true;
            match kind {
                USE => {
                    self.used(walk.at);
                    return walk.skip();
                }
                EXTERN_CRATE => {
                    self.extern_crate(walk.at);
                    return walk.skip();
                }
                MODULE => {
                    if !self.module(walk.at) {
                        return walk.skip();
                    }
                    outer = walk.at;
                }
                MACRO_DEF => return walk.skip(),
                _ => {}
            }
        }
        match kind {
            VISIBILITY => return walk.skip(),
            ATTR => {
                let is_ignored = matches!(parent, MODULE | ITEM_LIST)
                    || (parent == SOURCE_FILE && walk.is_nested);
                if is_ignored || !self.is_valued(walk.at) {
                    if !is_ignored {
                        self.attribute(walk.at);
                    }
                    return walk.skip();
                }
            }
            NAME if holds_items(walk.above(2)) => {
                if let Some(meaning) = meaning_of(parent) {
                    self.file
                        .bind(self.scope, self.tokens.text(walk.at), meaning);
                }
            }
            STMT_LIST => outer = self.enter_scope(ScopeKind::Block),
            ITEM_LIST if parent == MODULE => {
                let start = walk.open.last().map_or(walk.at, |module| module.outer);
                outer = self.inline_module(start, walk.at);
            }
            TOKEN_TREE => {
                self.macro_body(walk.at);
                return walk.skip();
            }
            PATH if parent != PATH && !(parent == PATH_TYPE && Self::is_anchored(walk)) => {
                outer = 1;
                walk.paths.push(OpenPath {
                    base: self.trail.len(),
                    start: walk.at,
                    is_rooted: false,
                });
            }
            NAME_REF if parent == PATH_SEGMENT => {
                if let Some(path) = walk.paths.last_mut() {
                    if self.trail.len() == path.base {
                        path.start = walk.at;
                    }
                    self.trail.push(self.tokens.text(walk.at));
                }
            }
            _ => {}
        }
        walk.open.push(Open { kind, outer });
    }

    fn is_anchored<'o, S: Iterator<Item = Step<'o>>>(walk: &Walk<S>) -> bool {
        walk.open.len().checked_sub(2).is_some_and(|index| {
            walk.open[index].kind == TYPE_ANCHOR && walk.open[index].outer == 1
        })
    }

    fn close<'o, S: Iterator<Item = Step<'o>>>(&mut self, walk: &mut Walk<S>) {
        let Some(Open { kind, outer }) = walk.open.pop() else {
            return;
        };
        match kind {
            PATH if outer == 1 => {
                if let Some(path) = walk.paths.pop() {
                    self.close_path(path.base, path.is_rooted, path.start);
                }
            }
            TYPE_ANCHOR if outer == 0 => walk.root_path(),
            STMT_LIST => self.scope = outer,
            ITEM_LIST if walk.above(1) == MODULE => self.scope = outer,
            _ => {}
        }
    }

    fn after_attributes(&self, start: usize) -> usize {
        let mut at = start;
        loop {
            at = match self.tokens.kind(at) {
                T![#] if self.tokens.kind(at + 1) == T![!] => self.tokens.after(at + 2),
                T![#] => self.tokens.after(at + 1),
                OUTER_DOC_COMMENT | INNER_DOC_COMMENT => at + 1,
                _ => return at,
            }
        }
    }

    pub fn after_visibility(&self, start: usize) -> usize {
        let is_restricted = self.tokens.kind(start + 1) == T!['('];
        match self.tokens.kind(start) {
            T![pub] if is_restricted => self.tokens.after(start + 1),
            T![pub] => start + 1,
            _ => start,
        }
    }

    fn placed_at(&self, at: usize) -> Option<Cow<'t, str>> {
        let is_place = self.tokens.is(at, IDENT, "path")
            && self.tokens.kind(at + 1) == T![=]
            && self.tokens.kind(at + 2) == STRING;
        let is_whole = self.tokens.is_close(at + 3) || self.tokens.kind(at + 3) == T![,];
        (is_place && is_whole).then(|| value_of(self.tokens.text(at + 2)))
    }

    fn metas(&self, start: usize) -> impl Iterator<Item = usize> + '_ {
        self.attributes(start, 1)
    }

    fn inner_metas(&self, start: usize) -> impl Iterator<Item = usize> + '_ {
        self.attributes(start, 2)
    }

    fn attributes(&self, start: usize, len: usize) -> impl Iterator<Item = usize> + '_ {
        let mut at = start;
        std::iter::from_fn(move || {
            while matches!(self.tokens.kind(at), OUTER_DOC_COMMENT | INNER_DOC_COMMENT) {
                at += 1;
            }
            let open = at + len;
            let is_attribute = self.tokens.kind(at) == T![#] && self.tokens.kind(open) == T!['['];
            is_attribute.then(|| {
                at = self.tokens.after(open);
                open + 1
            })
        })
    }

    fn configured(&self, meta: usize) -> Vec<Cow<'t, str>> {
        let open = meta + 1;
        if !self.tokens.is(meta, IDENT, "cfg_attr") || !self.tokens.is_open(open) {
            return Vec::new();
        }
        let close = self.tokens.pair(open);
        let mut found = Vec::new();
        let mut at = open + 1;
        while at < close {
            found.extend(self.placed_at(at));
            while at < close && self.tokens.kind(at) != T![,] {
                at = self.tokens.after(at);
            }
            at += 1;
        }
        found
    }

    fn module(&mut self, start: usize) -> bool {
        let visibility = self.after_attributes(start);
        let keyword = self.after_visibility(visibility);
        let name = keyword
            + if self.tokens.kind(keyword) == T![unsafe] {
                2
            } else {
                1
            };
        if self.tokens.kind(name + 1) == T!['{'] {
            return true;
        }
        let place = self.metas(start).find_map(|meta| self.placed_at(meta));
        let is_placed = place.is_some();
        let places = place
            .into_iter()
            .chain(self.metas(start).flat_map(|meta| self.configured(meta)))
            .collect();
        self.file.children.push(ChildFile {
            scope: self.scope,
            name: plain(self.tokens.text(name)),
            places,
            is_placed,
            is_private: keyword == visibility,
        });
        false
    }

    fn inline_module(&mut self, start: usize, open: usize) -> usize {
        let place = self
            .metas(start)
            .chain(self.inner_metas(open + 1))
            .find_map(|meta| self.placed_at(meta));
        let visibility = self.after_attributes(start);
        self.enter_scope(ScopeKind::Inline {
            name: plain(self.tokens.text(open - 1)),
            place,
            is_private: self.after_visibility(visibility) == visibility,
        })
    }

    fn extern_crate(&mut self, start: usize) {
        let named = self.after_visibility(self.after_attributes(start)) + 2;
        let meaning = if self.tokens.kind(named) == T![self] {
            Meaning::Root
        } else {
            Meaning::Outside
        };
        let bound = if self.tokens.kind(named + 1) == T![as] {
            named + 2
        } else {
            named
        };
        self.file.bind(self.scope, self.tokens.text(bound), meaning);
    }

    fn used(&mut self, start: usize) {
        let visibility = self.after_attributes(start);
        let keyword = self.after_visibility(visibility);
        if self.use_tree_end(keyword).is_some() {
            self.import(keyword, keyword != visibility, true);
        }
    }
}
