use std::fmt::Display;

use crate::position::Positions;
use crate::problem::Problem;

const BYTE_ORDER_MARK: char = '\u{feff}';

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct FileId(u32);

impl FileId {
    #[must_use]
    pub fn new(position: usize) -> Self {
        Self(u32::try_from(position).unwrap_or(u32::MAX))
    }

    #[must_use]
    pub const fn index(self) -> usize {
        self.0 as usize
    }
}

#[derive(Debug)]
pub struct Source {
    file: FileId,
    path: String,
    text: String,
    start: usize,
}

impl Source {
    #[must_use]
    pub fn new(file: FileId, path: impl Into<String>, text: impl Into<String>) -> Self {
        let text = text.into();
        let start = if text.starts_with(BYTE_ORDER_MARK) {
            BYTE_ORDER_MARK.len_utf8()
        } else {
            0
        };
        Self {
            file,
            path: path.into(),
            text,
            start,
        }
    }

    #[must_use]
    pub const fn file(&self) -> FileId {
        self.file
    }

    #[must_use]
    pub fn path(&self) -> &str {
        &self.path
    }

    #[must_use]
    pub fn text(&self) -> &str {
        &self.text[self.start..]
    }

    #[must_use]
    pub fn positions(&self) -> Positions<'_> {
        Positions::new(self.text())
    }

    #[must_use]
    pub fn syntax(&self, offset: usize, reason: impl Display) -> Problem {
        Problem::syntax(&self.path, self.positions().at(offset), reason)
    }
}

#[cfg(test)]
mod tests {
    use super::{FileId, Source};
    use crate::position::Position;

    const fn at(line: u32, column: u32) -> Position {
        Position { line, column }
    }

    fn source(text: &str) -> Source {
        Source::new(FileId::new(0), "a", text)
    }

    #[test]
    fn turns_offsets_into_lines_and_columns() {
        let source = source("ab\ncd\n\nef");
        let positions = source.positions();
        assert_eq!(positions.at(0), Position::START);
        assert_eq!(positions.at(4), at(2, 2));
        assert_eq!(positions.at(6), at(3, 1));
        assert_eq!(positions.at(8), at(4, 2));
    }

    #[test]
    fn counts_columns_in_utf16_units() {
        let text = "x\n日😀z";
        let source = source(text);
        let positions = source.positions();
        assert_eq!(positions.at(text.len() - 1), at(2, 4));
        assert_eq!(positions.at(text.len()), at(2, 5));
        assert_eq!(positions.at(4), at(2, 1));
    }

    #[test]
    fn drops_only_a_leading_byte_order_mark() {
        assert_eq!(source("\u{feff}a\u{feff}").text(), "a\u{feff}");
        assert_eq!(source("a").text(), "a");
    }
}
