use std::borrow::Cow;

use ra_ap_parser::SyntaxKind::{
    ATTR, DOC_COMMENT, IDENT, INNER_DOC_COMMENT, OUTER_DOC_COMMENT, STRING, TOMBSTONE,
};
use ra_ap_parser::{Output, Step, SyntaxKind, T, TopEntryPoint};

use super::reader::Reader;
use super::source::{Import, Meaning};
use super::syntax::parse;
use super::text_literal::value_of;
use super::tokens::Tokens;

const QUOTES: [&str; 4] = [
    "quote",
    "quote_spanned",
    "parse_quote",
    "parse_quote_spanned",
];
const DEFINITION: &str = "macro_rules";
const DOCUMENTATION: &str = "doc";
const COLONS: &str = "::";

#[derive(Clone, Copy, PartialEq, Eq)]
enum How {
    Code,
    Definition,
    Attribute,
}

#[derive(Clone, Copy)]
struct Used {
    base: usize,
    is_rooted: bool,
    is_public: bool,
    is_bound: bool,
}

pub fn is_whole(output: &Output) -> bool {
    output
        .iter()
        .all(|step| !matches!(step, Step::Error { .. }))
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

fn has_items(output: &Output) -> bool {
    let mut depth = 0_usize;
    output.iter().any(|step| {
        match step {
            Step::Enter { kind } => {
                depth += 1;
                return depth == 2 && !matches!(kind, ATTR | DOC_COMMENT);
            }
            Step::Exit => depth -= 1,
            Step::FloatSplit { ends_in_dot } => depth -= if ends_in_dot { 1 } else { 2 },
            Step::Token { .. } | Step::Error { .. } => {}
        }
        false
    })
}

const fn is_segment(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        IDENT | T![self] | T![super] | T![crate] | T![Self] | T![try]
    )
}

impl Reader<'_, '_> {
    fn path_end(&self, start: usize) -> usize {
        let mut at = start;
        while self.tokens.is_colons(at) && self.tokens.is_name(at + 2) {
            at += 3;
        }
        at
    }

    pub fn is_valued(&self, pound: usize) -> bool {
        let open = pound
            + if self.tokens.kind(pound + 1) == T![!] {
                2
            } else {
                1
            };
        let first = open + 1;
        let end = if self.tokens.is_colons(first) {
            self.path_end(first)
        } else {
            self.path_end(first + 1)
        };
        self.tokens.kind(end) == T![=]
    }

    pub fn attribute(&mut self, pound: usize) {
        let open = pound
            + if self.tokens.kind(pound + 1) == T![!] {
                2
            } else {
                1
            };
        let base = self.trail.len();
        let is_rooted = self.tokens.is_colons(open + 1);
        let first = open + if is_rooted { 3 } else { 1 };
        let end = self.path_end(first + 1);
        for at in (first..end).step_by(3) {
            self.trail.push(self.tokens.text(at));
        }
        let is_documentation = self.trail[base..] == [DOCUMENTATION] && !is_rooted;
        self.close_path(base, is_rooted, first);
        if self.tokens.is_open(end) && !is_documentation {
            self.scan(end, How::Attribute);
        }
    }

    pub fn macro_body(&mut self, open: usize) {
        let Some(bang) = open.checked_sub(1) else {
            return;
        };
        if self.tokens.kind(bang) != T![!] {
            return self.group(open, How::Definition);
        }
        let called = self.tokens.text(bang.saturating_sub(1));
        if QUOTES.contains(&called) {
            return;
        }
        let is_definition = called == DEFINITION && !self.tokens.is_colons(bang.saturating_sub(3));
        self.group(
            open,
            if is_definition {
                How::Definition
            } else {
                How::Code
            },
        );
    }

    fn may_start_item(&self, first: usize) -> bool {
        if starts_item(self.tokens.kind(first)) {
            return true;
        }
        let start = first + if self.tokens.is_colons(first) { 2 } else { 0 };
        if !self.tokens.is_name(start) {
            return false;
        }
        let end = self.path_end(start + 1);
        if self.tokens.kind(end) != T![!] {
            return self.tokens.is_name(first + 1);
        }
        let open = end + if self.tokens.is_open(end + 1) { 1 } else { 2 };
        self.tokens.kind(open) == T!['{'] || self.tokens.kind(self.tokens.after(open)) == T![;]
    }

    fn group(&mut self, open: usize, how: How) {
        let (first, end) = (open + 1, self.tokens.pair(open));
        if how == How::Code
            && self.may_start_item(first)
            && let Ok(output) = parse(self.tokens, first..end)
            && has_items(&output)
        {
            self.walk(&output, first, true);
        } else {
            self.scan(open, how);
        }
    }

    fn scan(&mut self, open: usize, how: How) {
        let end = self.tokens.pair(open);
        let mut at = open + 1;
        while at < end {
            let kind = self.tokens.kind(at);
            if kind == T![use]
                && let Some(after) = self.used_in(at, end, how)
            {
                at = after;
            } else if self.tokens.is_name(at) {
                at = self.path_in(at);
            } else if self.tokens.is_open(at) {
                if kind == T!['{'] {
                    self.group(at, how);
                } else {
                    self.scan(at, how);
                }
                at = self.tokens.after(at);
            } else {
                if how == How::Attribute && kind == STRING {
                    self.path_in_text(at);
                }
                at += 1;
            }
        }
    }

    fn used_in(&mut self, keyword: usize, end: usize, how: How) -> Option<usize> {
        let mut semicolon = keyword;
        while semicolon < end && self.tokens.kind(semicolon) != T![;] {
            semicolon = self.tokens.after(semicolon);
        }
        if semicolon >= end || self.use_tree_end(keyword)? != semicolon {
            return None;
        }
        let before = keyword - 1;
        let is_public = self.tokens.kind(before) == T![pub]
            || (self.tokens.kind(before) == T![')']
                && self.tokens.kind(self.tokens.pair(before) - 1) == T![pub]);
        self.import(keyword, is_public, how == How::Code);
        Some(semicolon + 1)
    }

    pub fn use_tree_end(&self, keyword: usize) -> Option<usize> {
        let first = keyword + 1;
        self.tree_end(if self.tokens.is_colons(first) {
            first + 2
        } else {
            first
        })
    }

    fn tree_end(&self, start: usize) -> Option<usize> {
        let kind = self.tokens.kind(start);
        if kind == T![*] {
            return Some(start + 1);
        }
        if kind == T!['{'] {
            let close = self.tokens.pair(start);
            let mut at = start + 1;
            while at < close {
                at = self.tree_end(at)?;
                if at < close && self.tokens.kind(at) != T![,] {
                    return None;
                }
                at += 1;
            }
            return Some(close + 1);
        }
        if !is_segment(kind) || kind == T![Self] {
            return None;
        }
        if self.tokens.is_colons(start + 1) {
            return self.tree_end(start + 3);
        }
        if self.tokens.kind(start + 1) == T![as] {
            let is_named = matches!(self.tokens.kind(start + 2), IDENT | T![_]);
            return is_named.then_some(start + 3);
        }
        Some(start + 1)
    }

    pub fn import(&mut self, keyword: usize, is_public: bool, is_bound: bool) {
        let first = keyword + 1;
        let is_rooted = self.tokens.is_colons(first);
        let used = Used {
            base: self.trail.len(),
            is_rooted,
            is_public,
            is_bound,
        };
        self.leaves(used, if is_rooted { first + 2 } else { first }, None);
        self.trail.truncate(used.base);
    }

    fn leaves(&mut self, used: Used, at: usize, start: Option<usize>) {
        let kind = self.tokens.kind(at);
        if kind == T![*] {
            let import = self.leaf(used, start.unwrap_or(at), true);
            if used.is_bound {
                self.file.bind_glob(self.scope, import);
            }
        } else if kind == T!['{'] {
            let close = self.tokens.pair(at);
            let mut next = at + 1;
            while next < close {
                self.leaves(used, next, None);
                while next < close && self.tokens.kind(next) != T![,] {
                    next = self.tokens.after(next);
                }
                next += 1;
            }
        } else if self.tokens.is_colons(at + 1) {
            self.trail.push(self.tokens.text(at));
            self.leaves(used, at + 3, start.or(Some(at)));
            self.trail.pop();
        } else {
            let is_the_module = kind == T![self] && self.trail.len() > used.base;
            if !is_the_module {
                self.trail.push(self.tokens.text(at));
            }
            let import = self.leaf(used, start.unwrap_or(at), false);
            let bound = if self.tokens.kind(at + 1) == T![as] {
                Some(self.tokens.text(at + 2))
            } else {
                self.trail.last().copied()
            };
            if let Some(bound) = bound.filter(|_| used.is_bound) {
                self.file.bind(self.scope, bound, Meaning::Import(import));
            }
            if !is_the_module {
                self.trail.pop();
            }
        }
    }

    fn leaf(&mut self, used: Used, start: usize, is_glob: bool) -> usize {
        let written = self.written(used.base, used.is_rooted, start);
        self.file.imports.push(Import {
            written,
            is_public: used.is_public,
            is_glob,
        });
        self.file.imports.len() - 1
    }

    fn path_in(&mut self, start: usize) -> usize {
        let before = |count: usize| start.checked_sub(count);
        let kind_before =
            |count: usize| before(count).map_or(TOMBSTONE, |index| self.tokens.kind(index));
        let follows_colons = before(2).is_some_and(|index| self.tokens.is_colons(index));
        let is_after_path =
            kind_before(3) == T![>] || before(3).is_some_and(|index| self.tokens.is_name(index));
        let is_led = follows_colons && !is_after_path;
        let is_variable = kind_before(1) == T![$] && self.tokens.kind(start) != T![crate];
        let is_continued = (follows_colons && !is_led) || is_variable;
        let base = self.trail.len();
        let end = self.path_end(start + 1);
        if is_continued || end == start + 1 && !is_led {
            return end;
        }
        for at in (start..end).step_by(3) {
            self.trail.push(self.tokens.text(at));
        }
        let may_end_in_module = self.may_end_in_module(end);
        self.mention(base, is_led, start, may_end_in_module);
        self.trail.truncate(base);
        end
    }

    fn may_end_in_module(&self, end: usize) -> bool {
        let is_called = matches!(self.tokens.kind(end), T!['('] | T!['{'] | T![!] | T![<]);
        let is_generic = self.tokens.is_colons(end) && self.tokens.kind(end + 2) == T![<];
        !is_called && !is_generic
    }

    fn path_in_text(&mut self, at: usize) {
        let Cow::Borrowed(text) = value_of(self.tokens.text(at)) else {
            return;
        };
        let Some((is_rooted, segments)) = path_of(text) else {
            return;
        };
        let base = self.trail.len();
        self.trail.extend(segments);
        self.mention(base, is_rooted, at, true);
        self.trail.truncate(base);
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
    let is_rooted = tokens.is_colons(0);
    let mut at = if is_rooted { 2 } else { 0 };
    let mut segments = Vec::new();
    while is_segment(tokens.kind(at)) {
        segments.push(tokens.text(at));
        at = arguments_end(&tokens, at + 1);
        if at == tokens.len() {
            return (segments.len() > 1).then_some((is_rooted, segments));
        }
        if !tokens.is_colons(at) {
            return None;
        }
        at += 2;
    }
    None
}

fn arguments_end(tokens: &Tokens<'_>, start: usize) -> usize {
    let first = if tokens.is_colons(start) && tokens.kind(start + 2) == T![<] {
        start + 2
    } else {
        start
    };
    if tokens.kind(first) != T![<] {
        return start;
    }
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
            break;
        }
    }
    at
}
