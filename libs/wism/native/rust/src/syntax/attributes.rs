use std::borrow::Cow;

use ra_ap_parser::SyntaxKind::{IDENT, INNER_DOC_COMMENT, OUTER_DOC_COMMENT, STRING};
use ra_ap_parser::T;

use super::file::{Candidate, Draft, End, Path};
use super::macros::scan_attribute;
use super::tokens::{Tokens, value_of};

const DOCUMENTATION: &str = "doc";
const PLACE: &str = "path";
const CONDITION: &str = "cfg_attr";
const CONFIGURATION: &str = "cfg";
const TEST: &str = "test";
const TESTS: [&str; 2] = [TEST, "bench"];
const MACRO_EXPORT: &str = "macro_export";
const WITHOUT_ITEMS: [&str; 10] = [
    CONFIGURATION,
    CONDITION,
    "allow",
    "deny",
    "derive",
    "expect",
    "forbid",
    "inline",
    "repr",
    "warn",
];

#[derive(Clone, Copy)]
struct Outcomes {
    may_hold: bool,
    may_fail: bool,
}

impl Outcomes {
    const OPEN: Self = Self {
        may_hold: true,
        may_fail: true,
    };
}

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

fn arguments<'r>(tokens: &'r Tokens<'_>, open: usize) -> impl Iterator<Item = usize> + 'r {
    let close = if tokens.is_open(open) {
        tokens.pair(open)
    } else {
        open
    };
    let mut next = open + 1;
    std::iter::from_fn(move || {
        let at = next;
        while next < close && tokens.kind(next) != T![,] {
            next = tokens.after(next);
        }
        next += 1;
        (at < close).then_some(at)
    })
}

fn configured<'t>(tokens: &Tokens<'t>, meta: usize) -> Vec<Cow<'t, str>> {
    if !tokens.is(meta, IDENT, CONDITION) {
        return Vec::new();
    }
    arguments(tokens, meta + 1)
        .flat_map(|at| {
            let own = placed_at(tokens, at);
            own.into_iter().chain(configured(tokens, at))
        })
        .collect()
}

fn outcomes(tokens: &Tokens<'_>, at: usize, is_test: bool) -> Outcomes {
    let inner: Vec<Outcomes> = arguments(tokens, at + 1)
        .map(|at| outcomes(tokens, at, is_test))
        .collect();
    match tokens.text(at) {
        "all" => Outcomes {
            may_hold: inner.iter().all(|one| one.may_hold),
            may_fail: inner.iter().any(|one| one.may_fail),
        },
        "any" => Outcomes {
            may_hold: inner.iter().any(|one| one.may_hold),
            may_fail: inner.iter().all(|one| one.may_fail),
        },
        "not" => inner.first().map_or(Outcomes::OPEN, |one| Outcomes {
            may_hold: one.may_fail,
            may_fail: one.may_hold,
        }),
        TEST => Outcomes {
            may_hold: is_test,
            may_fail: !is_test,
        },
        _ => Outcomes::OPEN,
    }
}

pub fn is_test(tokens: &Tokens<'_>, meta: usize) -> bool {
    let may_hold = |is_test| outcomes(tokens, meta + 2, is_test).may_hold;
    if tokens.is(meta, IDENT, CONFIGURATION) && tokens.is_open(meta + 1) {
        return !may_hold(false) && may_hold(true);
    }
    let end = tokens.path_end(tokens.after_root(meta) + 1);
    TESTS.contains(&tokens.text(end - 1)) && tokens.kind(end) != T![=]
}

pub fn is_macro_export(tokens: &Tokens<'_>, meta: usize) -> bool {
    tokens.is(meta, IDENT, MACRO_EXPORT)
}

pub fn meta_of(tokens: &Tokens<'_>, pound: usize) -> usize {
    bracket_of(tokens, pound) + 1
}

fn bracket_of(tokens: &Tokens<'_>, pound: usize) -> usize {
    let is_inner = tokens.kind(pound + 1) == T![!];
    let side = if is_inner { Side::Inner } else { Side::Outer };
    side.bracket(pound)
}

pub fn is_valued(tokens: &Tokens<'_>, pound: usize) -> bool {
    let first = tokens.after_root(meta_of(tokens, pound));
    tokens.kind(tokens.path_end(first + 1)) == T![=]
}

pub fn read<'t>(tokens: &Tokens<'t>, pound: usize, draft: &mut Draft<'t>) {
    let start = meta_of(tokens, pound);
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
        let names_items = is_path || !WITHOUT_ITEMS.contains(&tokens.text(first));
        scan_attribute(tokens, end, names_items, draft);
    }
}
