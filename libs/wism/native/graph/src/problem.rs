use crate::position::Position;

const SYNTAX: &str = "syntax";
const NOT_UTF8: &str = "utf8";
const UNREADABLE: &str = "unreadable";

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Problem {
    pub path: String,
    pub at: Position,
    pub rule: &'static str,
    pub message: String,
}

impl Problem {
    pub fn syntax(path: impl Into<String>, at: Position, reason: impl std::fmt::Display) -> Self {
        Self {
            path: path.into(),
            at,
            rule: SYNTAX,
            message: format!("The file does not parse, so wism may miss imports: {reason}"),
        }
    }

    pub fn unreadable(path: impl Into<String>, error: &std::io::Error) -> Self {
        let (rule, message) = if error.kind() == std::io::ErrorKind::InvalidData {
            (
                NOT_UTF8,
                "The file is not valid UTF-8, so wism cannot read it".to_owned(),
            )
        } else {
            (UNREADABLE, format!("wism cannot read the file: {error}"))
        };
        Self {
            path: path.into(),
            at: Position::START,
            rule,
            message,
        }
    }
}
