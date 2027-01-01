use vpa_lintframe::Lines;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Position {
    pub line: u32,
    pub column: u32,
}

impl Position {
    pub const START: Self = Self { line: 1, column: 1 };
}

pub struct Positions<'s> {
    text: &'s str,
    lines: Lines<'s>,
}

impl<'s> Positions<'s> {
    pub(crate) fn new(text: &'s str) -> Self {
        Self {
            text,
            lines: Lines::new(text),
        }
    }

    #[must_use]
    pub fn at(&self, offset: usize) -> Position {
        let at = self.text.floor_char_boundary(offset);
        let place = self.lines.place(at..at);
        Position {
            line: place.line,
            column: place.column,
        }
    }
}
