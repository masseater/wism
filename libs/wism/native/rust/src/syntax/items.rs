use ra_ap_parser::SyntaxKind::{
    ATTR, BLOCK_EXPR, CLOSURE_EXPR, CONST, CONST_PARAM, ENUM, EXTERN_CRATE, EXTERN_ITEM_LIST, FN,
    FOR_EXPR, IDENT_PAT, IF_EXPR, IMPL, ITEM_LIST, LET_EXPR, LET_STMT, MACRO_CALL, MACRO_DEF,
    MACRO_RULES, MATCH_ARM, MODULE, NAME, NAME_REF, PATH, PATH_EXPR, PATH_SEGMENT, PATH_TYPE,
    SOURCE_FILE, STATIC, STMT_LIST, STRUCT, TOKEN_TREE, TOMBSTONE, TRAIT, TYPE_ALIAS, TYPE_ANCHOR,
    TYPE_PARAM, UNION, USE, USE_TREE, VISIBILITY, WHILE_EXPR,
};
use ra_ap_parser::{Output, Step, SyntaxKind, T};

use super::file::{
    Draft, End, ItemKind, Local, Meaning, Path, ScopeId, ScopeKind, Usage, UseKind, plain,
};
use super::macros::Items;
use super::marks::{Extent, Marks};
use super::refusal::Refusal;
use super::tokens::Tokens;
use super::{attributes, macros, use_tree};

#[derive(Clone, Copy)]
enum Frame {
    Plain(SyntaxKind),
    Module { start: usize },
    Scope { kind: SyntaxKind, outer: ScopeId },
    Path,
    Anchor { is_cast: bool },
}

impl Frame {
    const fn kind(self) -> SyntaxKind {
        match self {
            Self::Plain(kind) | Self::Scope { kind, .. } => kind,
            Self::Module { .. } => MODULE,
            Self::Path => PATH,
            Self::Anchor { .. } => TYPE_ANCHOR,
        }
    }
}

struct OpenPath {
    base: usize,
    start: usize,
    is_global: bool,
}

struct Head {
    keyword: usize,
    is_private: bool,
    is_open: bool,
}

struct Walk<'r, 't, S> {
    tokens: &'r Tokens<'t>,
    draft: &'r mut Draft<'t>,
    steps: S,
    at: usize,
    open: Vec<Frame>,
    paths: Vec<OpenPath>,
    trail: Vec<&'t str>,
    marks: Marks<'t>,
    is_shown: bool,
    is_open: bool,
    is_unnamed: bool,
    refused: Option<(usize, String)>,
}

const fn holds_items(kind: SyntaxKind) -> bool {
    matches!(kind, SOURCE_FILE | ITEM_LIST | STMT_LIST)
}

const fn meaning_of<I>(kind: SyntaxKind) -> Option<Meaning<I>> {
    match kind {
        ENUM | STRUCT | TRAIT | TYPE_ALIAS | UNION => Some(Meaning::Type),
        CONST | FN | STATIC => Some(Meaning::Value),
        _ => None,
    }
}

const fn item_of(kind: SyntaxKind) -> Option<ItemKind> {
    match kind {
        CONST | STATIC | STRUCT => Some(ItemKind::Constant),
        MACRO_DEF | MACRO_RULES => Some(ItemKind::Macro),
        ENUM | FN | IMPL | MACRO_CALL | MODULE | TRAIT | TYPE_ALIAS | UNION => {
            Some(ItemKind::Other)
        }
        _ => None,
    }
}

const fn extent_of(kind: SyntaxKind) -> Option<Extent> {
    match kind {
        CLOSURE_EXPR | ENUM | FN | IF_EXPR | IMPL | MATCH_ARM | STMT_LIST | STRUCT | TRAIT
        | TYPE_ALIAS | UNION | WHILE_EXPR => Some(Extent::Inside),
        FOR_EXPR => Some(Extent::Body),
        LET_EXPR | LET_STMT => Some(Extent::Below),
        _ => None,
    }
}

pub fn read<'t>(
    tokens: &Tokens<'t>,
    output: &Output,
    first: usize,
    draft: &mut Draft<'t>,
) -> Option<Refusal> {
    let mut walk = Walk {
        tokens,
        draft,
        steps: output.iter(),
        at: first,
        open: Vec::new(),
        paths: Vec::new(),
        trail: Vec::new(),
        marks: Marks::default(),
        is_shown: false,
        is_open: false,
        is_unnamed: false,
        refused: None,
    };
    walk.run();
    walk.refused.map(|(at, reason)| Refusal {
        offset: tokens.start(at),
        reason,
    })
}

impl<'o, S: Iterator<Item = Step<'o>>> Walk<'_, '_, S> {
    fn run(&mut self) {
        while let Some(step) = self.steps.next() {
            match step {
                Step::Enter { kind } => self.enter(kind),
                Step::Exit => self.exit(),
                Step::Token {
                    kind,
                    n_input_tokens,
                } => {
                    self.token(kind);
                    self.at += usize::from(n_input_tokens);
                }
                Step::FloatSplit { ends_in_dot } => {
                    self.at += 1;
                    let closed = if ends_in_dot { 1 } else { 2 };
                    for _ in 0..closed {
                        self.exit();
                    }
                }
                Step::Error { msg } => self.refuse(msg),
            }
        }
    }

    fn token(&mut self, kind: SyntaxKind) {
        if kind == T![::] && self.above(1) == PATH_SEGMENT {
            self.make_global();
        } else if kind == T![as]
            && let Some(Frame::Anchor { is_cast }) = self.open.last_mut()
        {
            *is_cast = true;
        } else if kind == T![else] && self.above(1) == IF_EXPR {
            self.marks.start_other(self.draft);
        }
    }

    fn skip(&mut self) {
        let mut depth = 1_usize;
        while depth > 0 {
            match self.steps.next() {
                Some(Step::Enter { .. }) => depth += 1,
                Some(Step::Exit) => depth -= 1,
                Some(Step::Token { n_input_tokens, .. }) => self.at += usize::from(n_input_tokens),
                Some(Step::FloatSplit { .. }) => self.at += 1,
                Some(Step::Error { msg }) => self.refuse(msg),
                None => return,
            }
        }
    }

    fn refuse(&mut self, reason: &str) {
        self.refused
            .get_or_insert_with(|| (self.at, reason.to_owned()));
    }

    fn make_global(&mut self) {
        if let Some(path) = self.paths.last_mut() {
            path.is_global = true;
        }
    }

    fn above(&self, count: usize) -> SyntaxKind {
        self.open
            .len()
            .checked_sub(count)
            .map_or(TOMBSTONE, |index| self.open[index].kind())
    }

    fn enter(&mut self, kind: SyntaxKind) {
        let parent = self.above(1);
        self.mark(kind, parent);
        let frame = match kind {
            USE if holds_items(parent) => {
                self.import();
                Frame::Plain(kind)
            }
            EXTERN_CRATE if holds_items(parent) => {
                self.extern_crate();
                Frame::Plain(kind)
            }
            MODULE if holds_items(parent) => {
                self.module();
                Frame::Module { start: self.at }
            }
            VISIBILITY => {
                let is_restricted = self.tokens.kind(self.at + 1) == T!['('];
                let is_own = is_restricted && self.tokens.kind(self.at + 2) == T![self];
                self.is_shown |= !is_own;
                self.is_open |= !is_restricted;
                return self.skip();
            }
            USE_TREE => return self.skip(),
            ATTR if !attributes::is_valued(self.tokens, self.at) => {
                if attributes::is_test(self.tokens, attributes::meta_of(self.tokens, self.at)) {
                    self.mark_test(self.open.len().saturating_sub(1));
                }
                attributes::read(self.tokens, self.at, self.draft);
                return self.skip();
            }
            NAME => {
                self.name(parent);
                Frame::Plain(kind)
            }
            STMT_LIST => Frame::Scope {
                kind,
                outer: self.draft.enter(ScopeKind::Block),
            },
            ITEM_LIST => Frame::Scope {
                kind,
                outer: self.inline_module(),
            },
            TOKEN_TREE => {
                for Items { first, output } in macros::read(self.tokens, self.at, self.draft) {
                    read(self.tokens, &output, first, self.draft);
                }
                return self.skip();
            }
            TYPE_ANCHOR => Frame::Anchor { is_cast: false },
            PATH if parent != PATH && !(parent == PATH_TYPE && self.is_cast_to()) => {
                self.paths.push(OpenPath {
                    base: self.trail.len(),
                    start: self.at,
                    is_global: false,
                });
                Frame::Path
            }
            NAME_REF if parent == PATH_SEGMENT => {
                self.segment();
                Frame::Plain(kind)
            }
            _ => Frame::Plain(kind),
        };
        self.open.push(frame);
    }

    #[inline]
    fn exit(&mut self) {
        match self.open.pop() {
            Some(Frame::Path) => self.close_path(),
            Some(Frame::Anchor { is_cast: false }) => self.make_global(),
            Some(Frame::Scope { outer, .. }) => self.draft.leave(outer),
            _ => {}
        }
        self.marks.close(self.open.len(), self.draft);
    }

    fn mark(&mut self, kind: SyntaxKind, parent: SyntaxKind) {
        let depth = self.open.len();
        if let Some(extent) = extent_of(kind) {
            self.marks.open(depth, extent, self.draft);
        } else if kind == BLOCK_EXPR && parent == FOR_EXPR {
            self.marks.start_body(self.draft);
        }
        if kind != ATTR && (holds_items(parent) || parent == EXTERN_ITEM_LIST) {
            self.start_listed(kind, depth);
        }
    }

    fn start_listed(&mut self, kind: SyntaxKind, depth: usize) {
        self.is_shown = false;
        self.is_open = false;
        self.is_unnamed = false;
        let (mut is_test, mut is_exported) = (false, false);
        for meta in attributes::metas(self.tokens, self.at, attributes::Side::Outer) {
            is_test |= attributes::is_test(self.tokens, meta);
            is_exported |= attributes::is_macro_export(self.tokens, meta);
        }
        if is_test {
            self.mark_test(depth);
        }
        let is_file = kind == MODULE && self.declared_file().is_some();
        if let Some(item) = item_of(kind).filter(|_| !is_file && self.draft.starts_item()) {
            self.marks.open(depth, Extent::Inside, self.draft);
            self.draft.add_item(item, is_exported);
            self.is_unnamed = !matches!(kind, IMPL | MACRO_CALL);
        }
    }

    fn mark_test(&mut self, depth: usize) {
        self.marks.open(depth, Extent::Same, self.draft);
        self.draft.place.is_test = true;
    }

    fn name(&mut self, parent: SyntaxKind) {
        let name = self.tokens.text(self.at);
        if matches!(parent, IDENT_PAT | TYPE_PARAM | CONST_PARAM) {
            let is_value = parent == IDENT_PAT;
            if is_value {
                self.draft.use_name(name, UseKind::Pattern);
            }
            self.marks.bind(Local { name, is_value }, self.draft);
        } else if item_of(parent).is_some() {
            if let Some(meaning) = meaning_of(parent).filter(|_| holds_items(self.above(2))) {
                self.draft.bind(name, meaning, self.is_shown);
            }
            if self.is_unnamed {
                self.draft.name_item(name, self.is_shown, self.is_open);
            }
            self.is_unnamed = false;
        }
    }

    fn is_cast_to(&self) -> bool {
        let anchor = self.open.len().checked_sub(2).map(|index| self.open[index]);
        matches!(anchor, Some(Frame::Anchor { is_cast: true }))
    }

    fn segment(&mut self) {
        if let Some(path) = self.paths.last_mut() {
            if self.trail.len() == path.base {
                path.start = self.at;
            }
            self.trail.push(self.tokens.text(self.at));
        }
    }

    fn close_path(&mut self) {
        let Some(path) = self.paths.pop() else {
            return;
        };
        if self.trail.len() > path.base + 1 {
            let written = Path {
                is_global: path.is_global,
                names: self.trail[path.base..].iter().copied(),
                offset: self.tokens.start(path.start),
            };
            self.draft.mention(written, End::Item);
        }
        if let [name] = self.trail[path.base..] {
            let kind = match self.above(1) {
                MACRO_CALL => UseKind::Macro,
                PATH_EXPR => UseKind::Name,
                _ => UseKind::Type,
            };
            self.draft.use_name(name, kind);
        }
        self.trail.truncate(path.base);
    }

    fn head(&self, start: usize) -> Head {
        let visibility = attributes::after(self.tokens, start);
        let keyword = self.after_visibility(visibility);
        Head {
            keyword,
            is_private: keyword == visibility,
            is_open: keyword == visibility + 1,
        }
    }

    fn after_visibility(&self, start: usize) -> usize {
        let is_restricted = self.tokens.kind(start + 1) == T!['('];
        match self.tokens.kind(start) {
            T![pub] if is_restricted => self.tokens.after(start + 1),
            T![pub] => start + 1,
            _ => start,
        }
    }

    fn declared_file(&self) -> Option<(usize, Head)> {
        let head = self.head(self.at);
        let is_unsafe = self.tokens.kind(head.keyword) == T![unsafe];
        let name = head.keyword + if is_unsafe { 2 } else { 1 };
        (self.tokens.kind(name + 1) != T!['{']).then_some((name, head))
    }

    fn module(&mut self) {
        let Some((name, head)) = self.declared_file() else {
            return;
        };
        let metas = attributes::metas(self.tokens, self.at, attributes::Side::Outer);
        let candidates = attributes::candidates(self.tokens, metas);
        let name = self.tokens.text(name);
        self.draft
            .declare(name, candidates, head.is_private, head.is_open);
    }

    fn inline_module(&mut self) -> ScopeId {
        let start = match self.open.last() {
            Some(Frame::Module { start }) => *start,
            _ => self.at,
        };
        let outer = attributes::metas(self.tokens, start, attributes::Side::Outer);
        let inner = attributes::metas(self.tokens, self.at + 1, attributes::Side::Inner);
        let head = self.head(start);
        let kind = ScopeKind::Inline {
            name: plain(self.tokens.text(self.at - 1)),
            candidates: attributes::candidates(self.tokens, outer.chain(inner)),
            is_private: head.is_private,
            is_open: head.is_open,
        };
        self.draft.enter(kind)
    }

    fn extern_crate(&mut self) {
        let named = self.head(self.at).keyword + 2;
        let meaning = if self.tokens.kind(named) == T![self] {
            Meaning::Root
        } else {
            Meaning::Outside
        };
        let is_renamed = self.tokens.kind(named + 1) == T![as];
        let bound = named + if is_renamed { 2 } else { 0 };
        self.draft.bind(self.tokens.text(bound), meaning, false);
    }

    fn import(&mut self) {
        let Head {
            keyword,
            is_private,
            is_open,
        } = self.head(self.at);
        if use_tree::end(self.tokens, keyword).is_some() {
            let usage = Usage {
                is_public: !is_private,
                is_open,
                is_bound: true,
            };
            use_tree::read(self.tokens, keyword, usage, self.draft);
        }
    }
}
