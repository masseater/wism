use std::ops::Range;

use proc_macro2::TokenStream;

use super::tokens::Tokens;

pub struct Refusal {
    pub offset: usize,
    pub reason: String,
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

pub fn accept(tokens: &Tokens<'_>, range: Range<usize>) -> Result<(), Refusal> {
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
