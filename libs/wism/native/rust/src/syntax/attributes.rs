use std::borrow::Cow;

use ra_ap_parser::SyntaxKind::{IDENT, INNER_DOC_COMMENT, OUTER_DOC_COMMENT, STRING};
use ra_ap_parser::T;

use super::file::{Candidate, Draft, End, Path};
use super::macros::scan_attribute;
use super::tokens::{Tokens, value_of};

const DOCUMENTATION: &str = "doc";
const PLACE: &str = "path";
const CONDITION: &str = "cfg_attr";

#[derive(Clone, Copy)]
pub enum Side {
    Outer,
    Inner,
}

impl Side {
    const fn bracket(self, pound: usize) -> usize {
        match self {
            Self::Outer => pound + 1,
            Self::Inner => pound + 2,
        }
    }
}

pub fn after(tokens: &Tokens<'_>, start: usize) -> usize {
    let mut at = start;
    loop {
        at = match tokens.kind(at) {
            T![#] => tokens.after(Side::Outer.bracket(at)),
            OUTER_DOC_COMMENT => at + 1,
            _ => return at,
        }
    }
}

pub fn metas<'r>(
    tokens: &'r Tokens<'_>,
    start: usize,
    side: Side,
) -> impl Iterator<Item = usize> + 'r {
    let mut at = start;
    std::iter::from_fn(move || {
        while matches!(tokens.kind(at), OUTER_DOC_COMMENT | INNER_DOC_COMMENT) {
            at += 1;
        }
        let open = side.bracket(at);
        let is_attribute = tokens.kind(at) == T![#] && tokens.kind(open) == T!['['];
        is_attribute.then(|| {
            at = tokens.after(open);
            open + 1
        })
    })
}

pub fn candidates<'t>(
    tokens: &Tokens<'t>,
    metas: impl Iterator<Item = usize>,
) -> Vec<Candidate<'t>> {
    let metas: Vec<usize> = metas.collect();
    let conditional = metas.iter().flat_map(|meta| configured(tokens, *meta));
    let conditional = conditional.map(Candidate::Path);
    match metas.iter().find_map(|meta| placed_at(tokens, *meta)) {
        Some(place) => std::iter::once(Candidate::Path(place))
            .chain(conditional)
            .collect(),
        None => conditional.chain([Candidate::ByName]).collect(),
    }
}

fn placed_at<'t>(tokens: &Tokens<'t>, at: usize) -> Option<Cow<'t, str>> {
    let is_place = tokens.is(at, IDENT, PLACE)
        && tokens.kind(at + 1) == T![=]
        && tokens.kind(at + 2) == STRING;
    is_place.then(|| value_of(tokens.text(at + 2)))
}

fn configured<'t>(tokens: &Tokens<'t>, meta: usize) -> Vec<Cow<'t, str>> {
    let open = meta + 1;
    if !tokens.is(meta, IDENT, CONDITION) || !tokens.is_open(open) {
        return Vec::new();
    }
    let close = tokens.pair(open);
    let mut found = Vec::new();
    let mut at = open + 1;
    while at < close {
        found.extend(placed_at(tokens, at));
        found.extend(configured(tokens, at));
        while at < close && tokens.kind(at) != T![,] {
            at = tokens.after(at);
        }
        at += 1;
    }
    found
}

fn bracket_of(tokens: &Tokens<'_>, pound: usize) -> usize {
    let is_inner = tokens.kind(pound + 1) == T![!];
    let side = if is_inner { Side::Inner } else { Side::Outer };
    side.bracket(pound)
}

pub fn is_valued(tokens: &Tokens<'_>, pound: usize) -> bool {
    let first = tokens.after_root(bracket_of(tokens, pound) + 1);
    tokens.kind(tokens.path_end(first + 1)) == T![=]
}

pub fn read<'t>(tokens: &Tokens<'t>, pound: usize, draft: &mut Draft<'t>) {
    let start = bracket_of(tokens, pound) + 1;
    let first = tokens.after_root(start);
    let end = tokens.path_end(first + 1);
    let is_global = first != start;
    let names = tokens.path(first, end);
    let is_path = names.len() > 1;
    if is_path {
        let offset = tokens.start(first);
        let path = Path {
            is_global,
            names,
            offset,
        };
        draft.mention(path, End::Item);
    }
    let is_documentation = !is_path && !is_global && tokens.text(first) == DOCUMENTATION;
    if tokens.is_open(end) && !is_documentation {
        scan_attribute(tokens, end, draft);
    }
}
