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

pub fn parse(tokens: &Tokens<'_>, range: Range<usize>) -> Result<Output, Unparsed> {
    let output = TopEntryPoint::SourceFile.parse(&tokens.input(range.clone()));
    if is_whole(&output) && !tokens.has_errors() {
        return Ok(output);
    }
    let start = range.start.checked_sub(1).map_or(0, |last| tokens.end(last));
    match refusal(&tokens.whole()[start..tokens.start(range.end)]) {
        Some(Unparsed { offset, reason }) => Err(Unparsed {
            offset: start + offset,
            reason,
        }),
        None => Ok(output),
    }
}

pub fn read(text: &str) -> Result<RustFile<'_>, Unparsed> {
    let tokens = Tokens::new(text);
    let first = (0..tokens.len())
        .find(|index| !matches!(tokens.kind(*index), SHEBANG | FRONTMATTER))
        .unwrap_or_else(|| tokens.len());
    let output = parse(&tokens, first..tokens.len())?;
    let mut reader = Reader::new(&tokens);
    reader.walk(&output, first, false);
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
    fn keeps_the_spelling_of_a_raw_identifier() {
        let file = read("use crate::r#type::r#fn;\n").expect("the text parses");
        assert_eq!(
            file.segments(&file.imports[0].written),
            ["crate", "r#type", "r#fn"]
        );
    }
}
