use memchr::{memchr_iter, memrchr};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Position {
    pub line: usize,
    pub column: usize,
}

impl Position {
    pub const START: Self = Self { line: 1, column: 1 };
}

pub struct Lines<'t> {
    text: &'t str,
    offset: usize,
    at: Position,
}

fn wide_len(text: &str) -> usize {
    if text.is_ascii() {
        text.len()
    } else {
        text.chars().map(char::len_utf16).sum()
    }
}

impl<'t> Lines<'t> {
    #[must_use]
    pub const fn new(text: &'t str) -> Self {
        Self {
            text,
            offset: 0,
            at: Position::START,
        }
    }

    pub fn position(&mut self, offset: usize) -> Position {
        if offset < self.offset {
            *self = Self::new(self.text);
        }
        let end = self.text.floor_char_boundary(offset);
        let passed = &self.text[self.offset..end];
        if let Some(last) = memrchr(b'\n', passed.as_bytes()) {
            self.at.line += memchr_iter(b'\n', passed.as_bytes()).count();
            self.at.column = 1 + wide_len(&passed[last + 1..]);
        } else {
            self.at.column += wide_len(passed);
        }
        self.offset = end;
        self.at
    }
}

const BYTE_ORDER_MARK: char = '\u{feff}';

#[must_use]
pub fn without_mark(text: &str) -> &str {
    text.strip_prefix(BYTE_ORDER_MARK).unwrap_or(text)
}

#[must_use]
pub fn parent(path: &str) -> &str {
    path.rfind('/').map_or("", |index| &path[..index])
}

pub fn ancestors(path: &str) -> impl Iterator<Item = &str> {
    std::iter::successors(Some(parent(path)), |dir| {
        (!dir.is_empty()).then(|| parent(dir))
    })
}

#[must_use]
pub fn join(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        name.to_owned()
    } else {
        format!("{dir}/{name}")
    }
}

#[must_use]
pub fn inside<'a>(path: &'a str, dir: &str) -> Option<&'a str> {
    if dir.is_empty() {
        return Some(path);
    }
    path.strip_prefix(dir)?.strip_prefix('/')
}

#[must_use]
pub fn normalize(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            other => parts.push(other),
        }
    }
    Some(parts.join("/"))
}

#[must_use]
pub fn has_extension(path: &str, extensions: &[&str]) -> bool {
    std::path::Path::new(path)
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extensions
                .iter()
                .any(|wanted| extension.eq_ignore_ascii_case(wanted))
        })
}

#[cfg(test)]
mod tests {
    use super::{
        Lines, Position, ancestors, has_extension, inside, join, normalize, parent, without_mark,
    };

    const fn at(line: usize, column: usize) -> Position {
        Position { line, column }
    }

    #[test]
    fn turns_offsets_into_lines_and_columns() {
        let mut lines = Lines::new("ab\ncd\n\nef");
        assert_eq!(lines.position(0), Position::START);
        assert_eq!(lines.position(4), at(2, 2));
        assert_eq!(lines.position(6), at(3, 1));
        assert_eq!(lines.position(8), at(4, 2));
    }

    #[test]
    fn counts_columns_in_utf16_units() {
        let text = "x\n日😀z";
        let mut lines = Lines::new(text);
        assert_eq!(lines.position(text.len() - 1), at(2, 4));
        assert_eq!(lines.position(text.len()), at(2, 5));
    }

    #[test]
    fn drops_only_a_leading_byte_order_mark() {
        assert_eq!(without_mark("\u{feff}a\u{feff}"), "a\u{feff}");
        assert_eq!(without_mark("a"), "a");
    }

    #[test]
    fn works_on_slash_separated_paths() {
        assert_eq!(parent("a/b/c.ts"), "a/b");
        assert_eq!(parent("c.ts"), "");
        assert_eq!(ancestors("a/b/c.ts").collect::<Vec<_>>(), ["a/b", "a", ""]);
        assert_eq!(join("", "c.ts"), "c.ts");
        assert_eq!(join("a", "c.ts"), "a/c.ts");
        assert_eq!(inside("a/b/c.ts", "a"), Some("b/c.ts"));
        assert_eq!(inside("ab/c.ts", "a"), None);
        assert_eq!(inside("c.ts", ""), Some("c.ts"));
        assert_eq!(normalize("a/./b/../c.md"), Some("a/c.md".to_owned()));
        assert_eq!(normalize("../c.md"), None);
        assert!(has_extension("a/B.TS", &["ts"]));
        assert!(!has_extension("a/b.tsx", &["ts"]));
        assert!(!has_extension("Makefile", &["ts"]));
    }
}
