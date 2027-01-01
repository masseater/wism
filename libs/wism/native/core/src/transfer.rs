use std::collections::HashMap;

use wism_graph::{Edge, Export, FileId, Name, Problem, Reading, Target};

pub const HEADER_WORDS: usize = 6;
pub const EDGE_WORDS: usize = 13;
pub const NAME_WORDS: usize = 2;
pub const EXPORT_WORDS: usize = 3;
pub const PROBLEM_WORDS: usize = 5;
const WORD: usize = 4;
const FILE: u32 = 0;
const MODULE: u32 = 1;
const NONE: u32 = u32::MAX;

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

    fn edge(&mut self, edge: &'t Edge, names: usize) -> [u32; EDGE_WORDS] {
        let [kind, target, crate_file, from, item, file] = match &edge.target {
            Target::File(path) => [FILE, self.add(path), NONE, NONE, NONE, NONE],
            Target::Module {
                crate_file,
                from,
                module,
                item,
                file,
            } => [
                MODULE,
                self.add(module),
                self.add(crate_file),
                self.add(from),
                self.add(item),
                file.map_or(NONE, id),
            ],
        };
        [
            id(edge.from),
            kind,
            target,
            crate_file,
            from,
            item,
            file,
            self.add(&edge.specifier),
            edge.at.line,
            edge.at.column,
            u32::from(edge.is_test),
            word(names),
            word(edge.names.len()),
        ]
    }

    fn name(&mut self, name: &'t Name) -> [u32; NAME_WORDS] {
        let exported = name.exported.as_deref();
        [
            self.add(&name.name),
            exported.map_or(NONE, |exported| self.add(exported)),
        ]
    }

    fn export(&mut self, export: &'t Export) -> [u32; EXPORT_WORDS] {
        [
            id(export.file),
            self.add(&export.name),
            word(export.component),
        ]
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
pub fn encode(collected: &Reading) -> Vec<u32> {
    let Reading {
        edges,
        exports,
        tests,
        problems,
    } = collected;
    let names: usize = edges.iter().map(|edge| edge.names.len()).sum();
    let mut strings = Strings::default();
    let mut out = Vec::with_capacity(
        HEADER_WORDS
            + edges.len() * EDGE_WORDS
            + names * NAME_WORDS
            + exports.len() * EXPORT_WORDS
            + tests.len()
            + problems.len() * PROBLEM_WORDS,
    );
    out.extend_from_slice(&[
        word(edges.len()),
        word(names),
        word(exports.len()),
        word(tests.len()),
        word(problems.len()),
        0,
    ]);
    let mut before = 0;
    for edge in edges {
        out.extend_from_slice(&strings.edge(edge, before));
        before += edge.names.len();
    }
    for name in edges.iter().flat_map(|edge| &edge.names) {
        out.extend_from_slice(&strings.name(name));
    }
    for export in exports {
        out.extend_from_slice(&strings.export(export));
    }
    out.extend(tests.iter().copied().map(id));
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
    use super::{EDGE_WORDS, EXPORT_WORDS, HEADER_WORDS, NAME_WORDS, NONE, PROBLEM_WORDS, encode};
    use wism_graph::{Edge, Export, FileId, Name, Position, Problem, Reading, Target};

    fn text(buffer: &[u32], index: u32) -> String {
        let [edges, names, exports, tests, problems, count] = *buffer
            .first_chunk::<HEADER_WORDS>()
            .expect("the buffer has a header");
        let spans = HEADER_WORDS
            + edges as usize * EDGE_WORDS
            + names as usize * NAME_WORDS
            + exports as usize * EXPORT_WORDS
            + tests as usize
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
    fn writes_every_part_of_the_graph_and_a_shared_string_table() {
        let edges = vec![
            Edge {
                from: FileId::new(1),
                specifier: "./ä.ts".to_owned(),
                target: Target::File("ä.ts".to_owned()),
                at: Position { line: 2, column: 9 },
                names: vec![Name::used("a"), Name::exported("a", "b")],
                is_test: false,
            },
            Edge {
                from: FileId::new(3),
                specifier: "crate::app::K".to_owned(),
                target: Target::Module {
                    crate_file: "src/lib.rs".to_owned(),
                    from: "x::y".to_owned(),
                    module: "app".to_owned(),
                    item: "K".to_owned(),
                    file: Some(FileId::new(2)),
                },
                at: Position { line: 1, column: 5 },
                names: vec![Name::used("K")],
                is_test: true,
            },
        ];
        let buffer = encode(&Reading {
            edges,
            exports: vec![Export {
                file: FileId::new(3),
                name: "K".to_owned(),
                component: 4,
            }],
            tests: vec![FileId::new(5), FileId::new(6)],
            problems: vec![Problem::syntax(
                "a.ts",
                Position { line: 3, column: 4 },
                "expected `;`",
            )],
        });
        assert_eq!(buffer[..5], [2, 3, 1, 2, 1]);
        let word = |index: u32| text(&buffer, index);
        let (records, _) = buffer[HEADER_WORDS..].as_chunks::<EDGE_WORDS>();
        let [
            from,
            kind,
            target,
            outer,
            own,
            item,
            file,
            specifier,
            place @ ..,
        ] = records[0];
        assert_eq!(
            [from, kind, outer, own, item, file],
            [1, 0, NONE, NONE, NONE, NONE]
        );
        assert_eq!(place, [2, 9, 0, 0, 2]);
        assert_eq!([target, specifier].map(word), ["ä.ts", "./ä.ts"]);
        let [
            from,
            kind,
            target,
            outer,
            own,
            item,
            file,
            specifier,
            place @ ..,
        ] = records[1];
        assert_eq!([from, kind, file], [3, 1, 2]);
        assert_eq!(place, [1, 5, 1, 2, 1]);
        assert_eq!(
            [target, outer, own, item, specifier].map(word),
            ["app", "src/lib.rs", "x::y", "K", "crate::app::K"]
        );
        let names = HEADER_WORDS + 2 * EDGE_WORDS;
        let exports = names + 3 * NAME_WORDS;
        let tests = exports + EXPORT_WORDS;
        let problems = tests + 2;
        let [first, unnamed, again, other, last, none] = buffer[names..exports] else {
            panic!("every name has two words");
        };
        assert_eq!([unnamed, none], [NONE, NONE]);
        assert_eq!([first, again, other, last].map(word), ["a", "a", "b", "K"]);
        assert_eq!([buffer[exports], buffer[exports + 2]], [3, 4]);
        assert_eq!(word(buffer[exports + 1]), "K");
        assert_eq!(buffer[tests..problems], [5, 6]);
        assert_eq!(word(buffer[problems]), "a.ts");
        assert_eq!(word(buffer[problems + 1]), "syntax");
        assert_eq!(buffer[problems + 2..problems + 4], [3, 4]);
        assert!(word(buffer[problems + 4]).ends_with("expected `;`"));
    }

    #[test]
    fn writes_only_the_header_without_edges() {
        assert_eq!(encode(&Reading::default()), [0; HEADER_WORDS]);
    }
}
