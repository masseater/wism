use proc_macro2::{Delimiter, Literal, Spacing, Span, TokenStream, TokenTree};
use syn::ext::IdentExt;

pub struct TokenPath {
    pub path: Vec<String>,
    pub specifier: String,
    pub span: Span,
    pub may_end_in_module: bool,
}

pub enum Piece {
    Use(syn::ItemUse),
    Path(TokenPath),
    Group(Delimiter, TokenStream),
    Literal(Literal),
}

fn is_punct(trees: &[TokenTree], index: Option<usize>, wanted: char) -> bool {
    index
        .and_then(|index| trees.get(index))
        .is_some_and(|tree| matches!(tree, TokenTree::Punct(punct) if punct.as_char() == wanted))
}

fn is_ident(trees: &[TokenTree], index: Option<usize>, wanted: &str) -> bool {
    index
        .and_then(|index| trees.get(index))
        .is_some_and(|tree| matches!(tree, TokenTree::Ident(ident) if ident == wanted))
}

fn is_joined(trees: &[TokenTree], index: Option<usize>) -> bool {
    index.is_some_and(|index| {
        matches!(
            trees.get(index),
            Some(TokenTree::Punct(first))
                if first.as_char() == ':' && first.spacing() == Spacing::Joint
        ) && is_punct(trees, Some(index + 1), ':')
    })
}

fn is_led(trees: &[TokenTree], start: usize) -> bool {
    is_joined(trees, start.checked_sub(2))
        && !is_punct(trees, start.checked_sub(3), '>')
        && !matches!(
            start.checked_sub(3).and_then(|before| trees.get(before)),
            Some(TokenTree::Ident(_))
        )
}

fn is_continued(trees: &[TokenTree], start: usize) -> bool {
    (is_joined(trees, start.checked_sub(2)) && !is_led(trees, start))
        || (is_punct(trees, start.checked_sub(1), '$') && !is_ident(trees, Some(start), "crate"))
}

fn may_end_in_module(trees: &[TokenTree], end: usize) -> bool {
    let is_called = matches!(
        trees.get(end),
        Some(TokenTree::Group(group)) if group.delimiter() != Delimiter::Bracket
    ) || is_punct(trees, Some(end), '!')
        || is_punct(trees, Some(end), '<')
        || (is_joined(trees, Some(end)) && is_punct(trees, Some(end + 2), '<'));
    !is_called
}

fn path_at(trees: &[TokenTree], start: usize) -> Option<(TokenPath, usize)> {
    let (mut path, mut specifier) = if is_led(trees, start) {
        (vec![String::new()], vec![String::new()])
    } else {
        (Vec::new(), Vec::new())
    };
    let mut end = start;
    while let Some(TokenTree::Ident(ident)) = trees.get(end) {
        path.push(ident.unraw().to_string());
        specifier.push(ident.to_string());
        end += 1;
        if !(is_joined(trees, Some(end)) && matches!(trees.get(end + 2), Some(TokenTree::Ident(_))))
        {
            break;
        }
        end += 2;
    }
    let found = TokenPath {
        path,
        specifier: specifier.join("::"),
        span: trees.get(start)?.span(),
        may_end_in_module: may_end_in_module(trees, end),
    };
    Some((found, end.max(start + 1)))
}

fn use_at(trees: &[TokenTree], start: usize) -> Option<(syn::ItemUse, usize)> {
    let end = trees[start..]
        .iter()
        .position(|tree| matches!(tree, TokenTree::Punct(punct) if punct.as_char() == ';'))?
        + start
        + 1;
    let before = |count: usize| start.checked_sub(count);
    let first = if is_ident(trees, before(1), "pub") {
        start - 1
    } else if is_ident(trees, before(2), "pub") {
        start - 2
    } else {
        start
    };
    let item = syn::parse2(trees[first..end].iter().cloned().collect()).ok()?;
    Some((item, end))
}

fn piece_at(trees: &[TokenTree], index: usize) -> (Option<Piece>, usize) {
    match &trees[index] {
        TokenTree::Group(group) => (
            Some(Piece::Group(group.delimiter(), group.stream())),
            index + 1,
        ),
        TokenTree::Literal(literal) => (Some(Piece::Literal(literal.clone())), index + 1),
        TokenTree::Ident(ident) => {
            if ident == "use"
                && let Some((item, end)) = use_at(trees, index)
            {
                return (Some(Piece::Use(item)), end);
            }
            let is_continued = is_continued(trees, index);
            path_at(trees, index).map_or((None, index + 1), |(found, end)| {
                let is_path = found.path.len() > 1 && !is_continued;
                (is_path.then_some(Piece::Path(found)), end)
            })
        }
        TokenTree::Punct(_) => (None, index + 1),
    }
}

pub fn pieces(stream: TokenStream) -> Vec<Piece> {
    let trees: Vec<TokenTree> = stream.into_iter().collect();
    let mut found = Vec::new();
    let mut index = 0;
    while index < trees.len() {
        let (piece, next) = piece_at(&trees, index);
        found.extend(piece);
        index = next;
    }
    found
}
