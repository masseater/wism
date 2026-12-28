use std::ops::Range;

use ra_ap_parser::SyntaxKind::{ERROR, FLOAT_NUMBER, IDENT};
use ra_ap_parser::{Edition, Input, LexedStr, SyntaxKind, T};

pub const EDITION: Edition = Edition::Edition2021;

#[derive(Clone, Copy)]
struct Token {
    kind: SyntaxKind,
    start: u32,
    end: u32,
    link: u32,
}

pub struct Tokens<'t> {
    text: &'t str,
    list: Vec<Token>,
    has_errors: bool,
}

const fn closer_of(kind: SyntaxKind) -> Option<SyntaxKind> {
    match kind {
        T!['('] => Some(T![')']),
        T!['['] => Some(T![']']),
        T!['{'] => Some(T!['}']),
        _ => None,
    }
}

const fn closes(kind: SyntaxKind) -> bool {
    matches!(kind, T![')'] | T![']'] | T!['}'])
}

impl<'t> Tokens<'t> {
    pub fn new(text: &'t str) -> Self {
        let lexed = LexedStr::new(EDITION, text);
        let mut list: Vec<Token> = Vec::with_capacity(lexed.len());
        let mut open: Vec<(usize, SyntaxKind)> = Vec::new();
        let mut has_errors = lexed.errors().next().is_some();
        for index in 0..lexed.len() {
            let kind = lexed.kind(index);
            if kind.is_trivia() {
                continue;
            }
            has_errors |= kind == ERROR;
            let Range { start, end } = lexed.text_range(index);
            let at = list.len();
            let mut link = at;
            if let Some(closer) = closer_of(kind) {
                open.push((at, closer));
            } else if closes(kind) {
                match open.pop() {
                    Some((opener, closer)) if closer == kind => {
                        list[opener].link = at as u32;
                        link = opener;
                    }
                    _ => has_errors = true,
                }
            }
            list.push(Token {
                kind,
                start: start as u32,
                end: end as u32,
                link: link as u32,
            });
        }
        Self {
            text,
            list,
            has_errors: has_errors || !open.is_empty(),
        }
    }

    pub const fn whole(&self) -> &'t str {
        self.text
    }

    pub const fn has_errors(&self) -> bool {
        self.has_errors
    }

    pub const fn len(&self) -> usize {
        self.list.len()
    }

    pub fn kind(&self, index: usize) -> SyntaxKind {
        self.list
            .get(index)
            .map_or(SyntaxKind::EOF, |token| token.kind)
    }

    pub fn text(&self, index: usize) -> &'t str {
        self.list.get(index).map_or("", |token| {
            &self.text[token.start as usize..token.end as usize]
        })
    }

    pub fn start(&self, index: usize) -> usize {
        self.list
            .get(index)
            .map_or(self.text.len(), |token| token.start as usize)
    }

    pub fn end(&self, index: usize) -> usize {
        self.list
            .get(index)
            .map_or(self.text.len(), |token| token.end as usize)
    }

    pub fn is(&self, index: usize, kind: SyntaxKind, text: &str) -> bool {
        self.kind(index) == kind && self.text(index) == text
    }

    pub fn is_open(&self, index: usize) -> bool {
        closer_of(self.kind(index)).is_some()
    }

    pub fn is_close(&self, index: usize) -> bool {
        closes(self.kind(index))
    }

    pub fn pair(&self, index: usize) -> usize {
        self.list
            .get(index)
            .map_or(index, |token| token.link as usize)
    }

    pub fn after(&self, index: usize) -> usize {
        if self.is_open(index) {
            self.pair(index).max(index) + 1
        } else {
            index + 1
        }
    }

    pub fn is_joint(&self, index: usize) -> bool {
        self.list
            .get(index)
            .zip(self.list.get(index + 1))
            .is_some_and(|(token, next)| token.end == next.start)
    }

    pub fn is_colons(&self, index: usize) -> bool {
        self.kind(index) == T![:] && self.kind(index + 1) == T![:] && self.is_joint(index)
    }

    pub fn is_name(&self, index: usize) -> bool {
        let kind = self.kind(index);
        matches!(kind, IDENT | T![_]) || kind.is_keyword(EDITION)
    }

    fn follows_bang(&self, index: usize) -> bool {
        index
            .checked_sub(1)
            .is_some_and(|before| self.kind(before) == T![!])
    }

    fn is_word(&self, index: usize) -> bool {
        match self.kind(index) {
            IDENT => true,
            T![try] => self.kind(index + 1) != T!['{'] || self.follows_bang(index),
            _ => false,
        }
    }

    fn contextual(&self, index: usize) -> SyntaxKind {
        match SyntaxKind::from_contextual_keyword(self.text(index), EDITION) {
            None | Some(T![cfg] | T![cfg_attr]) => IDENT,
            Some(T![safe]) if self.kind(index + 1) == T![!] => IDENT,
            Some(kind) => kind,
        }
    }

    pub fn input(&self, range: Range<usize>) -> Input {
        let mut input = Input::with_capacity(range.len());
        for index in range {
            let kind = self.kind(index);
            if self.is_word(index) {
                input.push_ident(self.contextual(index), EDITION);
                continue;
            }
            input.push(kind, EDITION);
            let is_joint = if kind == FLOAT_NUMBER {
                !self.text(index).ends_with('.')
            } else {
                self.is_joint(index)
            };
            if is_joint {
                input.was_joint();
            }
        }
        input
    }
}
