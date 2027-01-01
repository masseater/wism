use ra_ap_parser::T;

use super::tokens::Tokens;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Visibility {
    Private,
    Restricted,
    Open,
}

impl Visibility {
    pub fn is_public(self) -> bool {
        self != Self::Private
    }

    pub fn read(tokens: &Tokens<'_>, start: usize) -> (Self, usize) {
        if tokens.kind(start) != T![pub] {
            return (Self::Private, start);
        }
        let open = start + 1;
        if tokens.kind(open) != T!['('] {
            return (Self::Open, open);
        }
        let visibility = if tokens.kind(open + 1) == T![self] {
            Self::Private
        } else {
            Self::Restricted
        };
        (visibility, tokens.after(open))
    }

    pub fn before(tokens: &Tokens<'_>, keyword: usize) -> Self {
        let last = keyword - 1;
        let start = if tokens.kind(last) == T![')'] {
            tokens.pair(last) - 1
        } else {
            last
        };
        Self::read(tokens, start).0
    }
}
