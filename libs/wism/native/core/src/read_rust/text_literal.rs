use std::borrow::Cow;

pub fn value_of(literal: &str) -> Cow<'_, str> {
    if let Some(raw) = literal.strip_prefix('r') {
        let quoted = raw.trim_start_matches('#');
        let hashes = raw.len() - quoted.len();
        let end = quoted.rfind('"').unwrap_or(quoted.len());
        debug_assert!(quoted.len() - end >= hashes);
        return Cow::Borrowed(quoted.get(1..end).unwrap_or(""));
    }
    let end = literal.rfind('"').unwrap_or(literal.len());
    let inner = literal.get(1..end).unwrap_or("");
    if inner.contains(['\\', '\r']) {
        syn::parse_str::<syn::LitStr>(literal)
            .map_or(Cow::Borrowed(inner), |text| Cow::Owned(text.value()))
    } else {
        Cow::Borrowed(inner)
    }
}
