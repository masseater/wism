use std::ops::Range;

use proc_macro2::TokenStream;
use ra_ap_parser::{Output, Step, TopEntryPoint};

use super::tokens::Tokens;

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

pub fn is_whole(output: &Output) -> bool {
    output
        .iter()
        .all(|step| !matches!(step, Step::Error { .. }))
}

pub fn parsed(tokens: &Tokens<'_>, range: Range<usize>) -> Output {
    TopEntryPoint::SourceFile.parse(&tokens.input(range))
}

pub fn accept(tokens: &Tokens<'_>, range: Range<usize>) -> Result<(), Unparsed> {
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
