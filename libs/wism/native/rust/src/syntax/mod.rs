mod attributes;
mod file;
mod items;
mod macros;
mod marks;
mod tokens;
mod use_tree;

use std::ops::Range;

use proc_macro2::TokenStream;
use ra_ap_parser::SyntaxKind::{FRONTMATTER, SHEBANG};
use wism_graph::{Problem, Source};

pub use file::{
    Candidate, ChildFile, End, Import, ImportId, ImportKind, ItemId, ItemKind, Lead, Meaning,
    Mention, RustFile, ScopeId, ScopeKind, Use, UseKind, Written,
};

use file::Draft;
use tokens::Tokens;

struct Refusal {
    offset: usize,
    reason: String,
}

fn refusal(text: &str) -> Option<Refusal> {
    let read = text.parse::<TokenStream>().map_err(|error| Refusal {
        offset: error.span().byte_range().start,
        reason: error.to_string(),
    });
    let parsed = read.and_then(|tokens| {
        syn::parse2::<syn::File>(tokens).map_err(|error| {
            let place = error.span().byte_range();
            Refusal {
                offset: if place.is_empty() {
                    text.trim_end().len()
                } else {
                    place.start
                },
                reason: error.to_string(),
            }
        })
    });
    parsed.err()
}

fn accept(tokens: &Tokens<'_>, range: Range<usize>) -> Result<(), Refusal> {
    let start = range
        .start
        .checked_sub(1)
        .map_or(0, |last| tokens.end(last));
    let refused = refusal(&tokens.whole()[start..tokens.start(range.end)]);
    refused.map_or(Ok(()), |Refusal { offset, reason }| {
        Err(Refusal {
            offset: start + offset,
            reason,
        })
    })
}

fn file_of(text: &str) -> Result<RustFile<'_>, Refusal> {
    let tokens = Tokens::new(text);
    let first = (0..tokens.len())
        .find(|index| !matches!(tokens.kind(*index), SHEBANG | FRONTMATTER))
        .unwrap_or_else(|| tokens.len());
    let all = first..tokens.len();
    if tokens.has_errors() {
        accept(&tokens, all.clone())?;
    }
    let mut draft = Draft::new();
    if let Some(refused) = items::read(&tokens, &tokens.parsed(all.clone()), first, &mut draft) {
        accept(&tokens, all)?;
        return Err(refused);
    }
    Ok(draft.finish())
}

pub fn read(source: &Source) -> Result<RustFile<'_>, Problem> {
    file_of(source.text()).map_err(|Refusal { offset, reason }| source.syntax(offset, reason))
}

#[cfg(test)]
mod tests {
    use wism_graph::{FileId, Position, Source};

    use super::{Candidate, read};

    fn source(text: &str) -> Source {
        Source::new(FileId::new(0), "a.rs", text)
    }

    fn stops_at(text: &str) -> (u32, u32) {
        let problem = read(&source(text)).expect_err("the text does not parse");
        let Position { line, column } = problem.at;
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
    fn reads_what_stands_below_a_shebang() {
        let text = "#!/usr/bin/env cargo\n//! A script.\n#![allow(dead_code)]\nuse a::b;\n";
        let source = source(text);
        let file = read(&source).expect("the text parses");
        let offsets: Vec<usize> = file.imports().map(|(_, one)| one.written.offset).collect();
        assert_eq!(offsets, [text.len() - "a::b;\n".len()]);
        assert_eq!(paths("#![allow(dead_code)]\nuse a;\n"), ["a"]);
    }

    #[test]
    fn refuses_brackets_that_do_not_match() {
        for text in [
            "f!(\n",
            "f! { a::b( }\n",
            "f! { mod a { ( } }\n",
            "f![a::b(];\n",
            "mod a { ]\n",
            "#[path = (\nmod a;\n",
            "f! { ` }\n",
            "f! { \\ }\n",
        ] {
            assert!(read(&source(text)).is_err(), "{text}");
        }
    }

    fn paths(text: &str) -> Vec<String> {
        let source = source(text);
        let file = read(&source).expect("the text parses");
        let imports = file.imports().map(|(_, import)| &import.written);
        let mentions = file.mentions().iter().map(|mention| &mention.written);
        imports
            .chain(mentions)
            .map(|written| file.specifier(written))
            .collect()
    }

    fn children(text: &str) -> Vec<String> {
        let source = source(text);
        let file = read(&source).expect("the text parses");
        let children = file.children().iter();
        children
            .map(|child| {
                let places = child.candidates.iter().map(|candidate| match candidate {
                    Candidate::Path(path) => path.as_ref(),
                    Candidate::ByName => child.name,
                });
                format!("{}: {}", child.name, places.collect::<Vec<_>>().join(", "))
            })
            .collect()
    }

    #[test]
    fn reads_the_manifest_of_a_single_file_package_as_no_code() {
        let text = "#!/usr/bin/env cargo\n---\n[dependencies]\na = \"1\"\n---\nuse a::b;\n";
        assert_eq!(paths(text), ["a::b"]);
        assert_eq!(
            paths("#!///usr/bin/env cargo\n#![allow(dead_code)]\n"),
            [""; 0]
        );
        assert_eq!(paths("#!/usr/bin/env cargo"), [""; 0]);
    }

    #[test]
    fn reads_the_items_that_only_a_macro_may_hold() {
        assert_eq!(
            paths(
                "cfg_if! { if #[cfg(unix)] { fn go(x: crate::a::B); static X: crate::a::C; } }\n"
            ),
            ["crate::a::B", "crate::a::C"]
        );
        assert_eq!(paths("wrap! { const _: crate::a::B; }\n"), ["crate::a::B"]);
        assert_eq!(
            paths("wrap! { &'static ::core::fmt::Debug }\n"),
            ["::core::fmt::Debug"]
        );
    }

    #[test]
    fn reads_the_calls_of_macros_that_are_named_like_a_keyword() {
        for name in [
            "safe", "try", "cfg", "auto", "default", "union", "raw", "yeet",
        ] {
            assert_eq!(
                paths(&format!(
                    "{name}! {{ use crate::a::B; mod c {{ use crate::d::E; }} }}\nfn go() {{ {name}!(crate::f::g()); }}\n"
                )),
                ["crate::a::B", "crate::d::E", "crate::f::g"],
                "{name}"
            );
            assert_eq!(
                paths(&format!(
                    "macro_rules! {name} {{ () => {{ $crate::a::b() }}; }}\nuse crate::c::D;\n"
                )),
                ["crate::c::D", "crate::a::b"],
                "{name}"
            );
        }
    }

    #[test]
    fn reads_the_path_of_a_module_below_any_condition() {
        for condition in ["unix", "version(\"1.70\")", "accessible(::std::mem::take)"] {
            let text = format!("#[cfg_attr({condition}, path = \"new.rs\")]\nmod a;\n");
            assert_eq!(children(&text), ["a: new.rs, a"], "{condition}");
        }
    }

    #[test]
    fn accepts_what_only_a_later_step_of_the_compiler_refuses() {
        assert_eq!(paths("fn go() -> crate::a::D;\n"), ["crate::a::D"]);
    }

    #[test]
    fn refuses_a_file_that_it_can_not_read_whole() {
        assert_eq!(stops_at("fn a(0..::b::C: u8) {}\n"), (1, 10));
        assert_eq!(stops_at("fn a() { match || b { _ => c::d() } }\n"), (1, 23));
        assert_eq!(stops_at("enum A { pub B(c::D) }\n"), (1, 10));
    }

    #[test]
    fn reads_every_member_of_a_group_whose_first_starts_at_the_root() {
        assert_eq!(
            paths("use {::a::B, crate::c::{D, e::*}};\nwrap! { use {::a::B, crate::c}; }\n"),
            ["::a::B", "crate::c::D", "crate::c::e", "::a::B", "crate::c"]
        );
        assert_eq!(paths("use ::{a::B, c::D};\n"), ["::a::B", "::c::D"]);
    }

    #[test]
    fn reads_a_word_that_older_editions_do_not_keep() {
        assert_eq!(
            paths("mod try;\nfn go() { try::go(); self::try::go(); try!(a::b()); }\n"),
            ["try::go", "self::try::go", "a::b"]
        );
    }

    #[test]
    fn takes_only_a_whole_path_from_the_text_of_an_attribute() {
        assert_eq!(
            paths("#[a(b = \"c::D<e::F>\", g = \"c::D <= 3\", h = \"c::D < 3\")]\nstruct I;\n"),
            ["c::D"]
        );
    }

    #[test]
    fn tells_the_attributes_of_a_module_from_those_of_its_first_item() {
        assert_eq!(
            children("mod a { #[path = \"x.rs\"] mod b; }\nmod c { #![path = \"y\"] mod d; }\n"),
            ["b: x.rs", "d: d"]
        );
    }

    #[test]
    fn keeps_the_spelling_of_a_raw_identifier() {
        assert_eq!(paths("use crate::r#type::r#fn;\n"), ["crate::r#type::r#fn"]);
    }
}
