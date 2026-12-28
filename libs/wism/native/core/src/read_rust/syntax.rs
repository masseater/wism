use std::borrow::Cow;

use proc_macro2::{Delimiter, LexError, Literal, Span, TokenStream};
use syn::ext::IdentExt;
use syn::punctuated::Punctuated;
use syn::visit::Visit;

use crate::text::{Lines, Position};

use super::source::{ChildFile, Import, Mention, Name, RustFile, Scope, ScopeKind, Written};
use super::tokens::{Piece, TokenPath, pieces};

const QUOTES: [&str; 4] = [
    "quote",
    "quote_spanned",
    "parse_quote",
    "parse_quote_spanned",
];
const SHEBANG: &str = "#!";

#[derive(Debug, PartialEq, Eq)]
pub struct Unparsed {
    pub at: Position,
    pub reason: String,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Tokens {
    Code,
    Definition,
    Attribute,
}

struct Leaf<'a> {
    path: &'a [&'a syn::Ident],
    at: Span,
    bound: Option<&'a syn::Ident>,
    glob: bool,
}

struct Reader {
    lines: Lines,
    scope: usize,
    file: RustFile,
}

fn name_of(ident: &syn::Ident) -> String {
    ident.unraw().to_string()
}

fn spelled<'a>(
    idents: impl Iterator<Item = &'a syn::Ident>,
    has_leading_colon: bool,
) -> (Vec<String>, String) {
    let (mut path, mut written) = if has_leading_colon {
        (vec![String::new()], vec![String::new()])
    } else {
        (Vec::new(), Vec::new())
    };
    for ident in idents {
        path.push(name_of(ident));
        written.push(ident.to_string());
    }
    (path, written.join("::"))
}

fn leaves<'a>(
    tree: &'a syn::UseTree,
    trail: &mut Vec<&'a syn::Ident>,
    start: Option<Span>,
    found: &mut impl FnMut(Leaf<'_>),
) {
    match tree {
        syn::UseTree::Path(path) => {
            trail.push(&path.ident);
            leaves(
                &path.tree,
                trail,
                start.or_else(|| Some(path.ident.span())),
                found,
            );
            trail.pop();
        }
        syn::UseTree::Name(name) => named(&name.ident, None, trail, start, found),
        syn::UseTree::Rename(rename) => {
            named(&rename.ident, Some(&rename.rename), trail, start, found);
        }
        syn::UseTree::Glob(glob) => found(Leaf {
            path: trail,
            at: start.unwrap_or_else(|| glob.star_token.spans[0]),
            bound: None,
            glob: true,
        }),
        syn::UseTree::Group(group) => {
            for item in &group.items {
                leaves(item, trail, None, found);
            }
        }
    }
}

fn named<'a>(
    ident: &'a syn::Ident,
    rename: Option<&'a syn::Ident>,
    trail: &mut Vec<&'a syn::Ident>,
    start: Option<Span>,
    found: &mut impl FnMut(Leaf<'_>),
) {
    let is_the_module = ident == "self" && !trail.is_empty();
    if !is_the_module {
        trail.push(ident);
    }
    found(Leaf {
        path: trail,
        at: start.unwrap_or_else(|| ident.span()),
        bound: rename.or_else(|| trail.last().copied()),
        glob: false,
    });
    if !is_the_module {
        trail.pop();
    }
}

fn text_of(value: &syn::Expr) -> Option<String> {
    match value {
        syn::Expr::Lit(syn::ExprLit {
            lit: syn::Lit::Str(text),
            ..
        }) => Some(text.value()),
        _ => None,
    }
}

const fn is_private(visibility: &syn::Visibility) -> bool {
    matches!(visibility, syn::Visibility::Inherited)
}

fn place_in(meta: &syn::Meta) -> Option<String> {
    let syn::Meta::NameValue(pair) = meta else {
        return None;
    };
    pair.path
        .is_ident("path")
        .then(|| text_of(&pair.value))
        .flatten()
}

fn placed(attributes: &[syn::Attribute]) -> Option<String> {
    attributes
        .iter()
        .find_map(|attribute| place_in(&attribute.meta))
}

fn places_by_configuration(attributes: &[syn::Attribute]) -> Vec<String> {
    attributes
        .iter()
        .filter(|attribute| attribute.path().is_ident("cfg_attr"))
        .filter_map(|attribute| {
            attribute
                .parse_args_with(Punctuated::<syn::Meta, syn::Token![,]>::parse_terminated)
                .ok()
        })
        .flatten()
        .filter_map(|meta| place_in(&meta))
        .collect()
}

const fn declared(item: &syn::Item) -> Option<(&syn::Ident, Name)> {
    match item {
        syn::Item::Enum(item) => Some((&item.ident, Name::Type)),
        syn::Item::Struct(item) => Some((&item.ident, Name::Type)),
        syn::Item::Trait(item) => Some((&item.ident, Name::Type)),
        syn::Item::TraitAlias(item) => Some((&item.ident, Name::Type)),
        syn::Item::Type(item) => Some((&item.ident, Name::Type)),
        syn::Item::Union(item) => Some((&item.ident, Name::Type)),
        syn::Item::Const(item) => Some((&item.ident, Name::Value)),
        syn::Item::Fn(item) => Some((&item.sig.ident, Name::Value)),
        syn::Item::Static(item) => Some((&item.ident, Name::Value)),
        _ => None,
    }
}

impl Reader {
    fn at(&self, span: Span) -> Position {
        self.lines.position(span.byte_range().start)
    }

    fn name(&mut self, name: String, meaning: Name) {
        self.file.scopes[self.scope]
            .names
            .entry(name)
            .or_default()
            .push(meaning);
    }

    fn within(&mut self, kind: ScopeKind, read: impl FnOnce(&mut Self)) {
        let outer = self.scope;
        self.scope = self.file.scopes.len();
        self.file.scopes.push(Scope::new(kind, outer));
        read(self);
        self.scope = outer;
    }

    fn mention(&mut self, found: TokenPath) {
        let written = Written {
            scope: self.scope,
            path: found.path,
            specifier: found.specifier,
            at: self.at(found.span),
        };
        self.file.mentions.push(Mention {
            written,
            may_end_in_module: found.may_end_in_module,
        });
    }

    fn import(&mut self, item: &syn::ItemUse, binds: bool) {
        let public = !is_private(&item.vis);
        leaves(&item.tree, &mut Vec::new(), None, &mut |leaf| {
            let (path, specifier) =
                spelled(leaf.path.iter().copied(), item.leading_colon.is_some());
            let written = Written {
                scope: self.scope,
                path,
                specifier,
                at: self.at(leaf.at),
            };
            let import = self.file.imports.len();
            self.file.imports.push(Import {
                written,
                public,
                glob: leaf.glob,
            });
            if !binds {
                return;
            }
            if leaf.glob {
                self.file.scopes[self.scope].globs.push(import);
            }
            if let Some(bound) = leaf.bound {
                self.name(name_of(bound), Name::Import(import));
            }
        });
    }

    fn tokens(&mut self, stream: TokenStream, how: Tokens) {
        if how == Tokens::Code
            && let Ok(file) = syn::parse2::<syn::File>(stream.clone())
            && !file.items.is_empty()
        {
            for item in &file.items {
                self.visit_item(item);
            }
        } else {
            self.scan(stream, how);
        }
    }

    fn scan(&mut self, stream: TokenStream, how: Tokens) {
        for piece in pieces(stream) {
            match piece {
                Piece::Use(item) => self.import(&item, how == Tokens::Code),
                Piece::Path(found) => self.mention(found),
                Piece::Group(Delimiter::Brace, inner) => self.tokens(inner, how),
                Piece::Group(_, inner) => self.scan(inner, how),
                Piece::Literal(literal) if how == Tokens::Attribute => self.text(&literal),
                Piece::Literal(_) => {}
            }
        }
    }

    fn text(&mut self, literal: &Literal) {
        let span = literal.span();
        let written = syn::parse_str::<syn::LitStr>(&literal.to_string());
        let path = written.and_then(|text| syn::parse_str::<syn::Path>(&text.value()));
        if let Some(found) = path.ok().and_then(|path| path_of(&path, span, true)) {
            self.mention(found);
        }
    }
}

fn path_of(path: &syn::Path, span: Span, may_end_in_module: bool) -> Option<TokenPath> {
    (path.segments.len() > 1).then(|| {
        let idents = path.segments.iter().map(|segment| &segment.ident);
        let (path, specifier) = spelled(idents, path.leading_colon.is_some());
        TokenPath {
            path,
            specifier,
            span,
            may_end_in_module,
        }
    })
}

impl<'ast> Visit<'ast> for Reader {
    fn visit_item(&mut self, item: &'ast syn::Item) {
        if let Some((ident, meaning)) = declared(item) {
            self.name(name_of(ident), meaning);
        }
        syn::visit::visit_item(self, item);
    }

    fn visit_item_use(&mut self, item: &'ast syn::ItemUse) {
        self.import(item, true);
    }

    fn visit_item_extern_crate(&mut self, item: &'ast syn::ItemExternCrate) {
        let bound = item.rename.as_ref().map_or(&item.ident, |(_, name)| name);
        let meaning = if item.ident == "self" {
            Name::Root
        } else {
            Name::Outside
        };
        self.name(name_of(bound), meaning);
    }

    fn visit_item_mod(&mut self, item: &'ast syn::ItemMod) {
        let place = placed(&item.attrs);
        let name = name_of(&item.ident);
        let is_private = is_private(&item.vis);
        if let Some((_, items)) = &item.content {
            let kind = ScopeKind::Inline {
                name,
                place,
                is_private,
            };
            self.within(kind, |reader| {
                for item in items {
                    reader.visit_item(item);
                }
            });
            return;
        }
        let is_placed = place.is_some();
        let places = place
            .into_iter()
            .chain(places_by_configuration(&item.attrs))
            .collect();
        self.file.scopes[self.scope].files.push(ChildFile {
            name,
            places,
            is_placed,
            is_private,
        });
    }

    fn visit_block(&mut self, block: &'ast syn::Block) {
        let has_items = block
            .stmts
            .iter()
            .any(|statement| matches!(statement, syn::Stmt::Item(_)));
        if has_items {
            self.within(ScopeKind::Block, |reader| {
                syn::visit::visit_block(reader, block);
            });
        } else {
            syn::visit::visit_block(self, block);
        }
    }

    fn visit_vis_restricted(&mut self, _: &'ast syn::VisRestricted) {}

    fn visit_path(&mut self, path: &'ast syn::Path) {
        let start = path.segments.first().map(|first| first.ident.span());
        if let Some(found) = start.and_then(|start| path_of(path, start, false)) {
            self.mention(found);
        }
        syn::visit::visit_path(self, path);
    }

    fn visit_macro(&mut self, mac: &'ast syn::Macro) {
        self.visit_path(&mac.path);
        let is_quoted = mac
            .path
            .segments
            .last()
            .is_some_and(|last| QUOTES.iter().any(|quote| last.ident == quote));
        if is_quoted {
            return;
        }
        let how = if mac.path.is_ident("macro_rules") {
            Tokens::Definition
        } else {
            Tokens::Code
        };
        self.tokens(mac.tokens.clone(), how);
    }

    fn visit_meta_list(&mut self, list: &'ast syn::MetaList) {
        self.visit_path(&list.path);
        if !list.path.is_ident("doc") {
            self.tokens(list.tokens.clone(), Tokens::Attribute);
        }
    }
}

fn without_shebang(text: &str) -> Cow<'_, str> {
    text.strip_prefix(SHEBANG)
        .filter(|rest| !rest.trim_start().starts_with('['))
        .map_or(Cow::Borrowed(text), |rest| Cow::Owned(format!("//{rest}")))
}

pub fn parse(text: &str) -> Result<syn::File, (usize, String)> {
    let tokens: TokenStream = without_shebang(text)
        .parse()
        .map_err(|error: LexError| (error.span().byte_range().start, error.to_string()))?;
    syn::parse2(tokens).map_err(|error| {
        let place = error.span().byte_range();
        let offset = if place.is_empty() {
            text.trim_end().len()
        } else {
            place.start
        };
        (offset, error.to_string())
    })
}

pub fn read(text: &str) -> Result<RustFile, Unparsed> {
    let lines = Lines::new(text);
    let parsed = parse(text).map_err(|(offset, reason)| Unparsed {
        at: lines.position(offset),
        reason,
    })?;
    let mut reader = Reader {
        lines,
        scope: 0,
        file: RustFile {
            scopes: vec![Scope::new(ScopeKind::File, 0)],
            imports: Vec::new(),
            mentions: Vec::new(),
        },
    };
    reader.visit_file(&parsed);
    Ok(reader.file)
}

#[cfg(test)]
mod tests {
    use super::read;
    use crate::text::Position;

    fn stops_at(text: &str) -> (usize, usize) {
        let Position { line, column } = read(text).expect_err("the text does not parse").at;
        (line, column)
    }

    #[test]
    fn names_the_place_where_a_file_stops_to_parse() {
        assert_eq!(stops_at("mod a;\nfn open() {\n"), (2, 11));
        assert_eq!(stops_at("mod a;\nlet x = 1;\n"), (2, 1));
        assert_eq!(stops_at("mod a;\nfn open()\n\n"), (2, 10));
        assert_eq!(stops_at("mod a;\nconst A: &str = \"ab;\n"), (2, 17));
    }

    #[test]
    fn keeps_positions_below_a_shebang() {
        let file = read("#!/usr/bin/env cargo\nuse a::b;\n").expect("the text parses");
        assert_eq!(file.imports[0].written.at, Position { line: 2, column: 5 });
        assert_eq!(
            read("#![allow(dead_code)]\nuse a;\n").map(|file| file.imports.len()),
            Ok(1)
        );
    }

    #[test]
    fn leaves_the_name_of_a_raw_identifier() {
        let file = read("use crate::r#type::r#fn;\n").expect("the text parses");
        let written = &file.imports[0].written;
        assert_eq!(written.path, ["crate", "type", "fn"]);
        assert_eq!(written.specifier, "crate::r#type::r#fn");
    }
}
