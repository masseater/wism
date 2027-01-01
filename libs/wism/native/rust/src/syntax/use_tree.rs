use ra_ap_parser::SyntaxKind::IDENT;
use ra_ap_parser::T;

use super::file::{Draft, ImportId, ImportKind, Meaning, Path, plain};
use super::tokens::{Tokens, is_segment};

#[derive(Clone, Copy)]
pub struct Usage {
    pub is_public: bool,
    pub is_bound: bool,
}

struct UseTree<'r, 't> {
    tokens: &'r Tokens<'t>,
    draft: &'r mut Draft<'t>,
    usage: Usage,
    trail: Vec<&'t str>,
}

pub fn end(tokens: &Tokens<'_>, keyword: usize) -> Option<usize> {
    tree_end(tokens, tokens.after_root(keyword + 1))
}

pub fn read<'t>(tokens: &Tokens<'t>, keyword: usize, usage: Usage, draft: &mut Draft<'t>) {
    let mut tree = UseTree {
        tokens,
        draft,
        usage,
        trail: Vec::new(),
    };
    tree.tree(false, keyword + 1);
}

fn tree_end(tokens: &Tokens<'_>, start: usize) -> Option<usize> {
    let kind = tokens.kind(start);
    if kind == T![*] {
        return Some(start + 1);
    }
    if kind == T!['{'] {
        let close = tokens.pair(start);
        let mut at = start + 1;
        while at < close {
            at = tree_end(tokens, tokens.after_root(at))?;
            if at < close && tokens.kind(at) != T![,] {
                return None;
            }
            at += 1;
        }
        return Some(close + 1);
    }
    if !is_segment(kind) {
        return None;
    }
    if tokens.is_colons(start + 1) {
        return tree_end(tokens, start + 3);
    }
    if tokens.kind(start + 1) == T![as] {
        let is_named = matches!(tokens.kind(start + 2), IDENT | T![_]);
        return is_named.then_some(start + 3);
    }
    Some(start + 1)
}

impl<'t> UseTree<'_, 't> {
    fn tree(&mut self, is_global: bool, start: usize) {
        let first = self.tokens.after_root(start);
        self.leaves(is_global || first != start, first, None);
    }

    fn leaves(&mut self, is_global: bool, at: usize, start: Option<usize>) {
        let kind = self.tokens.kind(at);
        if kind == T![*] {
            let import = self.leaf(is_global, start.unwrap_or(at), ImportKind::Glob);
            if self.usage.is_bound {
                self.draft.bind_glob(import);
            }
        } else if kind == T!['{'] {
            let close = self.tokens.pair(at);
            let mut next = at + 1;
            while next < close {
                self.tree(is_global, next);
                while next < close && self.tokens.kind(next) != T![,] {
                    next = self.tokens.after(next);
                }
                next += 1;
            }
        } else if self.tokens.is_colons(at + 1) {
            self.trail.push(self.tokens.text(at));
            self.leaves(is_global, at + 3, start.or(Some(at)));
            self.trail.pop();
        } else {
            let is_the_module = kind == T![self] && !self.trail.is_empty();
            if !is_the_module {
                self.trail.push(self.tokens.text(at));
            }
            let bound = if self.tokens.kind(at + 1) == T![as] {
                self.tokens.text(at + 2)
            } else {
                self.trail.last().copied().unwrap_or_default()
            };
            let kind = ImportKind::Named((bound != "_").then(|| plain(bound)));
            let import = self.leaf(is_global, start.unwrap_or(at), kind);
            if self.usage.is_bound {
                self.draft.bind(bound, Meaning::Import(import), false);
            }
            if !is_the_module {
                self.trail.pop();
            }
        }
    }

    fn leaf(&mut self, is_global: bool, start: usize, kind: ImportKind<'t>) -> ImportId {
        let path = Path {
            is_global,
            names: self.trail.iter().copied(),
            offset: self.tokens.start(start),
        };
        self.draft.import(path, self.usage.is_public, kind)
    }
}
