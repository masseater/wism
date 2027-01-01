use std::collections::HashMap;

use wism_graph::{Edge, FileId, FileModule, Problem, Target};

use crate::collect::Collected;

pub const HEADER_WORDS: usize = 4;
pub const EDGE_WORDS: usize = 8;
pub const MODULE_WORDS: usize = 2;
pub const PROBLEM_WORDS: usize = 5;
const WORD: usize = 4;
const FILE: u32 = 0;
const MODULE: u32 = 1;
const NOWHERE: u32 = u32::MAX;

#[derive(Default)]
struct Strings<'t> {
    index: HashMap<&'t str, u32>,
    spans: Vec<u32>,
    blob: Vec<u8>,
}

fn word(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

fn id(file: FileId) -> u32 {
    word(file.index())
}

impl<'t> Strings<'t> {
    fn add(&mut self, value: &'t str) -> u32 {
        if let Some(found) = self.index.get(value) {
            return *found;
        }
        let index = word(self.spans.len() / 2);
        self.spans.push(word(self.blob.len()));
        self.spans.push(word(value.len()));
        self.blob.extend_from_slice(value.as_bytes());
        self.index.insert(value, index);
        index
    }

    fn edge(&mut self, edge: &'t Edge) -> [u32; EDGE_WORDS] {
        let (kind, target, file) = match &edge.target {
            Target::File(path) => (FILE, path, NOWHERE),
            Target::Module { path, file } => (MODULE, path, file.map_or(NOWHERE, id)),
        };
        [
            id(edge.from),
            kind,
            self.add(target),
            file,
            self.add(&edge.specifier),
            edge.at.line,
            edge.at.column,
            u32::from(edge.wildcard),
        ]
    }

    fn module(&mut self, module: &'t FileModule) -> [u32; MODULE_WORDS] {
        [id(module.file), self.add(&module.path)]
    }

    fn problem(&mut self, problem: &'t Problem) -> [u32; PROBLEM_WORDS] {
        [
            self.add(&problem.path),
            self.add(problem.rule),
            problem.at.line,
            problem.at.column,
            self.add(&problem.message),
        ]
    }
}

#[must_use]
pub fn encode(collected: &Collected) -> Vec<u32> {
    let Collected {
        edges,
        modules,
        problems,
    } = collected;
    let mut strings = Strings::default();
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
        out.extend_from_slice(&strings.edge(edge));
    }
    for module in modules {
        out.extend_from_slice(&strings.module(module));
    }
    for problem in problems {
        out.extend_from_slice(&strings.problem(problem));
    }
    let Strings {
        spans, mut blob, ..
    } = strings;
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
    use crate::collect::Collected;
    use wism_graph::{Edge, FileId, FileModule, Position, Problem, Target};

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

    #[test]
    fn writes_edges_modules_problems_and_a_shared_string_table() {
        let edges = vec![
            Edge {
                from: FileId::new(1),
                specifier: "./ä.ts".to_owned(),
                target: Target::File("ä.ts".to_owned()),
                at: Position { line: 2, column: 9 },
                wildcard: true,
            },
            Edge {
                from: FileId::new(3),
                specifier: "crate::app".to_owned(),
                target: Target::Module {
                    path: "app".to_owned(),
                    file: Some(FileId::new(2)),
                },
                at: Position { line: 1, column: 5 },
                wildcard: false,
            },
        ];
        let buffer = encode(&Collected {
            edges,
            modules: vec![FileModule {
                file: FileId::new(3),
                path: "x::y".to_owned(),
            }],
            problems: vec![Problem::syntax(
                "a.ts",
                Position { line: 3, column: 4 },
                "expected `;`",
            )],
        });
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
        assert_eq!(encode(&Collected::default()), [0; HEADER_WORDS]);
    }
}
