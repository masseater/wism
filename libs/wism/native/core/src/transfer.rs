use std::collections::HashMap;

use crate::import::{Collected, Edge, FileModule, Problem, Target};

pub const HEADER_WORDS: usize = 4;
pub const EDGE_WORDS: usize = 8;
pub const MODULE_WORDS: usize = 2;
pub const PROBLEM_WORDS: usize = 5;
const WORD: usize = 4;
const FILE: u32 = 0;
const MODULE: u32 = 1;
const NOWHERE: u32 = u32::MAX;
const MODULE_SEPARATOR: &str = "::";

#[derive(Default)]
struct Strings {
    index: HashMap<String, u32>,
    spans: Vec<u32>,
    blob: Vec<u8>,
}

impl Strings {
    fn add(&mut self, value: &str) -> u32 {
        if let Some(found) = self.index.get(value) {
            return *found;
        }
        let index = (self.spans.len() / 2) as u32;
        self.spans.push(self.blob.len() as u32);
        self.spans.push(value.len() as u32);
        self.blob.extend_from_slice(value.as_bytes());
        self.index.insert(value.to_owned(), index);
        index
    }
}

fn word(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

struct Encoder {
    positions: HashMap<String, u32>,
    strings: Strings,
}

impl Encoder {
    fn new(files: Vec<String>) -> Self {
        Self {
            positions: files
                .into_iter()
                .enumerate()
                .map(|(index, file)| (file, word(index)))
                .collect(),
            strings: Strings::default(),
        }
    }

    fn file(&self, path: &str) -> u32 {
        self.positions.get(path).copied().unwrap_or(NOWHERE)
    }

    fn edge(&mut self, edge: &Edge) -> [u32; EDGE_WORDS] {
        let (kind, target, file) = match &edge.target {
            Target::File(path) => (FILE, self.strings.add(path), NOWHERE),
            Target::Module { path, file } => (
                MODULE,
                self.strings.add(&path.join(MODULE_SEPARATOR)),
                file.as_ref().map_or(NOWHERE, |file| self.file(file)),
            ),
        };
        [
            self.file(&edge.from),
            kind,
            target,
            file,
            self.strings.add(&edge.specifier),
            word(edge.at.line),
            word(edge.at.column),
            u32::from(edge.wildcard),
        ]
    }

    fn module(&mut self, module: &FileModule) -> [u32; MODULE_WORDS] {
        [
            self.file(&module.file),
            self.strings.add(&module.path.join(MODULE_SEPARATOR)),
        ]
    }

    fn problem(&mut self, problem: &Problem) -> [u32; PROBLEM_WORDS] {
        [
            self.strings.add(&problem.path),
            self.strings.add(problem.rule),
            word(problem.at.line),
            word(problem.at.column),
            self.strings.add(&problem.message),
        ]
    }
}

#[must_use]
pub fn encode(files: Vec<String>, collected: &Collected) -> Vec<u32> {
    let Collected {
        edges,
        modules,
        problems,
    } = collected;
    let mut encoder = Encoder::new(files);
    let mut out = Vec::with_capacity(
        HEADER_WORDS
            + edges.len() * EDGE_WORDS
            + modules.len() * MODULE_WORDS
            + problems.len() * PROBLEM_WORDS,
    );
    out.extend_from_slice(&[
        word(edges.len()),
        word(modules.len()),
        word(problems.len()),
        0,
    ]);
    for edge in edges {
        out.extend_from_slice(&encoder.edge(edge));
    }
    for module in modules {
        out.extend_from_slice(&encoder.module(module));
    }
    for problem in problems {
        out.extend_from_slice(&encoder.problem(problem));
    }
    let Strings {
        spans, mut blob, ..
    } = encoder.strings;
    out[HEADER_WORDS - 1] = word(spans.len() / 2);
    out.extend_from_slice(&spans);
    blob.resize(blob.len().next_multiple_of(WORD), 0);
    out.extend(
        blob.as_chunks::<WORD>()
            .0
            .iter()
            .map(|chunk| u32::from_le_bytes(*chunk)),
    );
    out
}

#[cfg(test)]
mod tests {
    use super::{EDGE_WORDS, HEADER_WORDS, MODULE_WORDS, NOWHERE, PROBLEM_WORDS, encode};
    use crate::fixture::files;
    use crate::import::{Collected, Edge, FileModule, Problem, Target};
    use crate::text::Position;

    fn text(buffer: &[u32], index: u32) -> String {
        let [edges, modules, problems, count] = *buffer
            .first_chunk::<HEADER_WORDS>()
            .expect("the buffer has a header");
        let spans = HEADER_WORDS
            + edges as usize * EDGE_WORDS
            + modules as usize * MODULE_WORDS
            + problems as usize * PROBLEM_WORDS;
        let blob: Vec<u8> = buffer[spans + count as usize * 2..]
            .iter()
            .flat_map(|value| value.to_le_bytes())
            .collect();
        let start = buffer[spans + index as usize * 2] as usize;
        let length = buffer[spans + index as usize * 2 + 1] as usize;
        String::from_utf8(blob[start..start + length].to_vec()).expect("the text is UTF-8")
    }

    fn module(names: &[&str]) -> Vec<String> {
        files(names)
    }

    #[test]
    fn writes_edges_modules_problems_and_a_shared_string_table() {
        let edges = vec![
            Edge {
                from: "b.ts".to_owned(),
                specifier: "./ä.ts".to_owned(),
                target: Target::File("ä.ts".to_owned()),
                at: Position { line: 2, column: 9 },
                wildcard: true,
            },
            Edge {
                from: "src/x.rs".to_owned(),
                specifier: "crate::app".to_owned(),
                target: Target::Module {
                    path: module(&["app"]),
                    file: Some("src/app.rs".to_owned()),
                },
                at: Position { line: 1, column: 5 },
                wildcard: false,
            },
        ];
        let buffer = encode(
            files(&["a.ts", "b.ts", "src/app.rs", "src/x.rs"]),
            &Collected {
                edges,
                modules: vec![FileModule {
                    file: "src/x.rs".to_owned(),
                    path: module(&["x", "y"]),
                }],
                problems: vec![Problem::syntax(
                    "a.ts",
                    Position { line: 3, column: 4 },
                    "expected `;`",
                )],
            },
        );
        assert_eq!(buffer[..4], [2, 1, 1, 8]);
        let (records, _) = buffer[HEADER_WORDS..].as_chunks::<EDGE_WORDS>();
        let [from, kind, target, file, specifier, line, column, wildcard] = records[0];
        assert_eq!(
            [from, kind, file, line, column, wildcard],
            [1, 0, NOWHERE, 2, 9, 1]
        );
        assert_eq!(text(&buffer, target), "ä.ts");
        assert_eq!(text(&buffer, specifier), "./ä.ts");
        let [from, kind, target, file, specifier, _, _, wildcard] = records[1];
        assert_eq!([from, kind, file, wildcard], [3, 1, 2, 0]);
        assert_eq!(text(&buffer, target), "app");
        assert_eq!(text(&buffer, specifier), "crate::app");
        let modules = HEADER_WORDS + 2 * EDGE_WORDS;
        assert_eq!(buffer[modules], 3);
        assert_eq!(text(&buffer, buffer[modules + 1]), "x::y");
        let problems = modules + MODULE_WORDS;
        assert_eq!(text(&buffer, buffer[problems]), "a.ts");
        assert_eq!(text(&buffer, buffer[problems + 1]), "syntax");
        assert_eq!(buffer[problems + 2..problems + 4], [3, 4]);
        assert!(text(&buffer, buffer[problems + 4]).ends_with("expected `;`"));
    }

    #[test]
    fn writes_only_the_header_without_edges() {
        assert_eq!(encode(Vec::new(), &Collected::default()), [0; HEADER_WORDS]);
    }
}
