#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Position {
    pub line: usize,
    pub column: usize,
}

impl Position {
    pub const START: Self = Self { line: 1, column: 1 };
}

struct Wide {
    end: usize,
    surplus: usize,
}

pub struct Lines {
    starts: Vec<usize>,
    wide: Vec<Wide>,
}

fn wide_of(text: &str) -> Vec<Wide> {
    if text.is_ascii() {
        return Vec::new();
    }
    let mut surplus = 0;
    text.char_indices()
        .filter(|(_, character)| !character.is_ascii())
        .map(|(index, character)| {
            surplus += character.len_utf8() - character.len_utf16();
            Wide {
                end: index + character.len_utf8(),
                surplus,
            }
        })
        .collect()
}

impl Lines {
    #[must_use]
    pub fn new(text: &str) -> Self {
        let mut starts = vec![0];
        starts.extend(text.match_indices('\n').map(|(index, _)| index + 1));
        Self {
            starts,
            wide: wide_of(text),
        }
    }

    fn surplus(&self, offset: usize) -> usize {
        let count = self.wide.partition_point(|wide| wide.end <= offset);
        count
            .checked_sub(1)
            .map_or(0, |last| self.wide[last].surplus)
    }

    #[must_use]
    pub fn position(&self, offset: usize) -> Position {
        let line = self.starts.partition_point(|start| *start <= offset);
        let start = self.starts[line - 1];
        let surplus = self.surplus(offset) - self.surplus(start);
        Position {
            line,
            column: offset - start - surplus + 1,
        }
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
        let lines = Lines::new("ab\ncd\n\nef");
        assert_eq!(lines.position(0), Position::START);
        assert_eq!(lines.position(4), at(2, 2));
        assert_eq!(lines.position(6), at(3, 1));
        assert_eq!(lines.position(8), at(4, 2));
    }

    #[test]
    fn counts_columns_in_utf16_units() {
        let text = "x\n日😀z";
        let lines = Lines::new(text);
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
