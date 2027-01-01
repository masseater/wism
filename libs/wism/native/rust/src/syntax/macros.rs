use std::borrow::Cow;

use ra_ap_parser::SyntaxKind::{INNER_DOC_COMMENT, OUTER_DOC_COMMENT, STRING, TOMBSTONE};
use ra_ap_parser::{Output, SyntaxKind, T, TopEntryPoint};

use super::file::{Draft, End, Path};
use super::tokens::{Tokens, is_segment, is_whole, value_of};
use super::use_tree;

const QUOTES: [&str; 4] = [
    "quote",
    "quote_spanned",
    "parse_quote",
    "parse_quote_spanned",
];
const DEFINITION: &str = "macro_rules";
const COLONS: &str = "::";

#[derive(Clone, Copy, PartialEq, Eq)]
enum How {
    Code,
    Definition,
    Attribute,
}

pub struct Items {
    pub first: usize,
    pub output: Output,
}

struct Group<'r, 't> {
    tokens: &'r Tokens<'t>,
    draft: &'r mut Draft<'t>,
    how: How,
    items: Vec<Items>,
}

pub fn read<'t>(tokens: &Tokens<'t>, open: usize, draft: &mut Draft<'t>) -> Vec<Items> {
    let Some(bang) = open.checked_sub(1) else {
        return Vec::new();
    };
    let called = tokens.text(bang.saturating_sub(1));
    let how = if tokens.kind(bang) != T![!] || called == DEFINITION {
        How::Definition
    } else if QUOTES.contains(&called) {
        return Vec::new();
    } else {
        How::Code
    };
    let mut group = Group {
        tokens,
        draft,
        how,
        items: Vec::new(),
    };
    group.group(open);
    group.items
}

pub fn scan_attribute<'t>(tokens: &Tokens<'t>, open: usize, draft: &mut Draft<'t>) {
    let mut group = Group {
        tokens,
        draft,
        how: How::Attribute,
        items: Vec::new(),
    };
    group.scan(open);
}

const fn starts_item(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        T![#]
            | OUTER_DOC_COMMENT
            | INNER_DOC_COMMENT
            | T![pub]
            | T![use]
            | T![mod]
            | T![fn]
            | T![const]
            | T![static]
            | T![struct]
            | T![enum]
            | T![trait]
            | T![impl]
            | T![type]
            | T![extern]
            | T![unsafe]
            | T![async]
            | T![macro]
    )
}

fn may_start_item(tokens: &Tokens<'_>, first: usize) -> bool {
    if starts_item(tokens.kind(first)) {
        return true;
    }
    let start = tokens.after_root(first);
    if !tokens.is_name(start) {
        return false;
    }
    let end = tokens.path_end(start + 1);
    if tokens.kind(end) != T![!] {
        return tokens.is_name(first + 1);
    }
    let open = end + if tokens.is_open(end + 1) { 1 } else { 2 };
    tokens.kind(open) == T!['{'] || tokens.kind(tokens.after(open)) == T![;]
}

impl Group<'_, '_> {
    fn group(&mut self, open: usize) {
        let (first, end) = (open + 1, self.tokens.pair(open));
        let items = (self.how == How::Code && may_start_item(self.tokens, first))
            .then(|| self.tokens.parsed(first..end))
            .filter(is_whole);
        if let Some(output) = items {
            self.items.push(Items { first, output });
        } else {
            self.scan(open);
        }
    }

    fn scan(&mut self, open: usize) {
        let end = self.tokens.pair(open);
        let mut at = open + 1;
        while at < end {
            let kind = self.tokens.kind(at);
            if kind == T![use]
                && let Some(after) = self.import(at, end)
            {
                at = after;
            } else if self.tokens.is_name(at) {
                at = self.path(at);
            } else if self.tokens.is_open(at) {
                if kind == T!['{'] {
                    self.group(at);
                } else {
                    self.scan(at);
                }
                at = self.tokens.after(at);
            } else {
                if self.how == How::Attribute && kind == STRING {
                    self.text(at);
                }
                at += 1;
            }
        }
    }

    fn import(&mut self, keyword: usize, end: usize) -> Option<usize> {
        let mut semicolon = keyword;
        while semicolon < end && self.tokens.kind(semicolon) != T![;] {
            semicolon = self.tokens.after(semicolon);
        }
        if semicolon >= end || use_tree::end(self.tokens, keyword)? != semicolon {
            return None;
        }
        let before = keyword - 1;
        let is_public = self.tokens.kind(before) == T![pub]
            || (self.tokens.kind(before) == T![')']
                && self.tokens.kind(self.tokens.pair(before) - 1) == T![pub]);
        let usage = use_tree::Usage {
            is_public,
            is_bound: self.how == How::Code,
        };
        use_tree::read(self.tokens, keyword, usage, self.draft);
        Some(semicolon + 1)
    }

    fn path(&mut self, start: usize) -> usize {
        let before = |count: usize| start.checked_sub(count);
        let kind_before =
            |count: usize| before(count).map_or(TOMBSTONE, |index| self.tokens.kind(index));
        let follows_colons = before(2).is_some_and(|index| self.tokens.is_colons(index));
        let is_after_path =
            kind_before(3) == T![>] || before(3).is_some_and(|index| self.tokens.is_name(index));
        let is_global = follows_colons && !is_after_path;
        let is_variable = kind_before(1) == T![$] && self.tokens.kind(start) != T![crate];
        let is_continued = (follows_colons && !is_global) || is_variable;
        let end = self.tokens.path_end(start + 1);
        if is_continued || end == start + 1 && !is_global {
            return end;
        }
        let path = Path {
            is_global,
            names: self.tokens.path(start, end),
            offset: self.tokens.start(start),
        };
        self.draft.mention(path, self.end_of(end));
        end
    }

    fn end_of(&self, end: usize) -> End {
        let is_called = matches!(self.tokens.kind(end), T!['('] | T!['{'] | T![!] | T![<]);
        let is_generic = self.tokens.is_colons(end) && self.tokens.kind(end + 2) == T![<];
        if is_called || is_generic {
            End::Item
        } else {
            End::Anything
        }
    }

    fn text(&mut self, at: usize) {
        let Cow::Borrowed(text) = value_of(self.tokens.text(at)) else {
            return;
        };
        if let Some((is_global, names)) = path_of(text) {
            let offset = self.tokens.start(at);
            let path = Path {
                is_global,
                names,
                offset,
            };
            self.draft.mention(path, End::Anything);
        }
    }
}

fn path_of(text: &str) -> Option<(bool, Vec<&str>)> {
    if !text.contains(COLONS) {
        return None;
    }
    let tokens = Tokens::new(text);
    let output = TopEntryPoint::Type.parse(&tokens.input(0..tokens.len()));
    if tokens.has_errors() || !is_whole(&output) {
        return None;
    }
    let mut at = tokens.after_root(0);
    let is_global = at > 0;
    let mut segments = Vec::new();
    while is_segment(tokens.kind(at)) {
        segments.push(tokens.text(at));
        at = arguments_end(&tokens, at + 1);
        if at == tokens.len() {
            return (segments.len() > 1).then_some((is_global, segments));
        }
        if !tokens.is_colons(at) {
            return None;
        }
        at += 2;
    }
    None
}

fn arguments_end(tokens: &Tokens<'_>, start: usize) -> usize {
    let after = tokens.after_root(start);
    let first = if tokens.kind(after) == T![<] {
        after
    } else {
        return start;
    };
    let mut depth = 0_usize;
    let mut at = first;
    while at < tokens.len() {
        match tokens.kind(at) {
            T![<] => depth += 1,
            T![>] if tokens.kind(at - 1) != T![-] => depth -= 1,
            _ => {}
        }
        at = tokens.after(at);
        if depth == 0 {
            return at;
        }
    }
    start
}
