use std::ops::Range;

use proc_macro2::TokenStream;
use ra_ap_parser::SyntaxKind::{FRONTMATTER, SHEBANG};
use ra_ap_parser::{Output, TopEntryPoint};

use super::reader::Reader;
use super::source::RustFile;
use super::tokens::Tokens;
use super::trees::is_whole;

#[derive(Debug, PartialEq, Eq)]
pub struct Unparsed {
    pub offset: usize,
    pub reason: String,
}

fn refusal(text: &str) -> Option<Unparsed> {
    let read = text.parse::<TokenStream>().map_err(|error| Unparsed {
        offset: error.span().byte_range().start,
        reason: error.to_string(),
    });
    let parsed = read.and_then(|tokens| {
        syn::parse2::<syn::File>(tokens).map_err(|error| {
            let place = error.span().byte_range();
            Unparsed {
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

fn parsed(tokens: &Tokens<'_>, range: Range<usize>) -> Output {
    TopEntryPoint::SourceFile.parse(&tokens.input(range))
}

fn accept(tokens: &Tokens<'_>, range: Range<usize>) -> Result<(), Unparsed> {
    let start = range
        .start
        .checked_sub(1)
        .map_or(0, |last| tokens.end(last));
    let refused = refusal(&tokens.whole()[start..tokens.start(range.end)]);
    refused.map_or(Ok(()), |Unparsed { offset, reason }| {
        Err(Unparsed {
            offset: start + offset,
            reason,
        })
    })
}

pub fn parse(tokens: &Tokens<'_>, range: Range<usize>) -> Result<Output, Unparsed> {
    let output = parsed(tokens, range.clone());
    if !is_whole(&output) || tokens.has_errors() {
        accept(tokens, range)?;
    }
    Ok(output)
}

pub fn read(text: &str) -> Result<RustFile<'_>, Unparsed> {
    let tokens = Tokens::new(text);
    let first = (0..tokens.len())
        .find(|index| !matches!(tokens.kind(*index), SHEBANG | FRONTMATTER))
        .unwrap_or_else(|| tokens.len());
    let all = first..tokens.len();
    if tokens.has_errors() {
        accept(&tokens, all.clone())?;
    }
    let mut reader = Reader::new(&tokens);
    let is_whole = reader.walk(&parsed(&tokens, all.clone()), first, false);
    if !is_whole {
        accept(&tokens, all)?;
    }
    Ok(reader.end())
}

#[cfg(test)]
mod tests {
    use super::read;
    use crate::text::{Lines, Position};

    fn stops_at(text: &str) -> (usize, usize) {
        let unparsed = read(text).expect_err("the text does not parse");
        let Position { line, column } = Lines::new(text).position(unparsed.offset);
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
        let file = read(text).expect("the text parses");
        let written = &file.imports[0].written;
        assert_eq!(&text[written.offset..], "a::b;\n");
        assert_eq!(
            read("#![allow(dead_code)]\nuse a;\n").map(|file| file.imports.len()),
            Ok(1)
        );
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
        ] {
            assert!(read(text).is_err(), "{text}");
        }
    }

    fn paths(text: &str) -> Vec<String> {
        let file = read(text).expect("the text parses");
        let imports = file.imports.iter().map(|import| &import.written);
        let mentions = file.mentions.iter().map(|mention| &mention.written);
        imports
            .chain(mentions)
            .map(|written| {
                let lead = if written.is_rooted { "::" } else { "" };
                format!("{lead}{}", file.segments(written).join("::"))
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
    fn accepts_what_only_a_later_step_of_the_compiler_refuses() {
        assert_eq!(
            paths("enum A { pub B(crate::a::C) }\nfn go() -> crate::a::D;\n"),
            ["crate::a::C", "crate::a::D"]
        );
    }

    #[test]
    fn tells_the_attributes_of_a_module_from_those_of_its_first_item() {
        let file = read("mod a { #[path = \"x.rs\"] mod b; }\nmod c { #![path = \"y\"] mod d; }\n")
            .expect("the text parses");
        let children: Vec<_> = file
            .children
            .iter()
            .map(|child| (child.name, child.places.concat()))
            .collect();
        assert_eq!(children, [("b", "x.rs".to_owned()), ("d", String::new())]);
    }

    #[test]
    fn keeps_the_spelling_of_a_raw_identifier() {
        let file = read("use crate::r#type::r#fn;\n").expect("the text parses");
        assert_eq!(
            file.segments(&file.imports[0].written),
            ["crate", "r#type", "r#fn"]
        );
    }
}
