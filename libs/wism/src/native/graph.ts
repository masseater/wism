import { stringWords, wordBytes, spanText, wordAt } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import type { Finding, Graph, GraphEdge, ImportTarget, ImportedName } from "#/rule.ts";

/** @hime5 wism.graph.header */
const HEADER = { edges: 0, names: 1, exports: 2, tests: 3, problems: 4, strings: 5 } as const;

/** @hime5 wism.graph.header-words */
const HEADER_WORDS = Rec.size(HEADER);

/** @hime5 wism.graph.edge */
const EDGE = {
  from: 0,
  kind: 1,
  target: 2,
  crate: 3,
  inside: 4,
  item: 5,
  file: 6,
  specifier: 7,
  line: 8,
  column: 9,
  test: 10,
  names: 11,
  count: 12,
} as const;

/** @hime5 wism.graph.edge-words */
const EDGE_WORDS = Rec.size(EDGE);

/** @hime5 wism.graph.name */
const NAME = { name: 0, as: 1 } as const;

/** @hime5 wism.graph.name-words */
const NAME_WORDS = Rec.size(NAME);

/** @hime5 wism.graph.export */
const EXPORT = { file: 0, name: 1, component: 2 } as const;

/** @hime5 wism.graph.export-words */
const EXPORT_WORDS = Rec.size(EXPORT);

/** @hime5 wism.graph.test-words */
const TEST_WORDS = 1;

/** @hime5 wism.graph.no-alias */
const NO_ALIAS = 4_294_967_295;

/** @hime5 wism.graph.problem */
const PROBLEM = { file: 0, rule: 1, line: 2, column: 3, message: 4 } as const;

/** @hime5 wism.graph.problem-words */
const PROBLEM_WORDS = Rec.size(PROBLEM);

/** @hime5 wism.graph.utf8 */
const UTF8 = "utf8";

/** @hime5 wism.graph.byte */
const BYTE = 1;

/** @hime5 wism.graph.module-kind */
const MODULE_KIND = 1;

/** @hime5 wism.graph.in-test */
const IN_TEST = 1;

/** @hime5 wism.graph.module-separator */
const MODULE_SEPARATOR = "::";

/**
 * @hime5 wism.graph.collected
 * @stability experimental
 */
export interface Collected {
  readonly edges: Graph["edges"];
  readonly exports: Graph["exports"];
  readonly tests: Graph["tests"];
  readonly problems: readonly Finding[];
}

/** @hime5 wism.graph.table */
interface Table {
  readonly start: number;
  readonly count: number;
  readonly width: number;
}

const rowsOf = ({ start, count, width }: Table): readonly number[] =>
  pipe(
    Arr.makeBy(count, (index) => start + index * width),
    Arr.take(count),
  );

const endOf = ({ start, count, width }: Table): number => start + count * width;

const stringsAt = (words: Uint32Array, spans: number): ((index: number) => string) => {
  const blob = new Uint8Array(
    words.buffer,
    words.byteOffset + (spans + wordAt(words)(HEADER.strings) * stringWords()) * wordBytes(),
  );
  return spanText(words)(blob, UTF8)(spans, BYTE);
};

const namesOf = (module: string): readonly string[] =>
  pipe(module, Str.split(MODULE_SEPARATOR), Arr.filter(Str.isNonEmpty));

/** @hime5 wism.graph.reader */
interface Reader {
  readonly word: (at: number) => number;
  readonly text: (at: number) => string;
  readonly file: (at: number) => Option.Option<string>;
}

const targetAt =
  ({ word, text, file }: Reader) =>
  (row: number): ImportTarget => {
    if (word(row + EDGE.kind) !== MODULE_KIND) {
      return { type: "file", value: text(row + EDGE.target) };
    }
    const target = {
      type: "module",
      crate: text(row + EDGE.crate),
      from: namesOf(text(row + EDGE.inside)),
      module: namesOf(text(row + EDGE.target)),
      item: namesOf(text(row + EDGE.item)),
    } as const;
    return Option.match(file(row + EDGE.file), {
      onNone: () => target,
      onSome: (found) => ({ ...target, file: found }),
    });
  };

const nameAt =
  ({ word, text }: Reader) =>
  (row: number): ImportedName => {
    const name = text(row + NAME.name);
    if (word(row + NAME.as) === NO_ALIAS) {
      return { name };
    }
    return { name, as: text(row + NAME.as) };
  };

const edgeAt =
  (reader: Reader, names: readonly ImportedName[]) =>
  (row: number): GraphEdge => {
    const { word, text, file } = reader;
    const start = word(row + EDGE.names);
    return {
      from: Option.getOrElse(file(row + EDGE.from), () => ""),
      specifier: text(row + EDGE.specifier),
      target: targetAt(reader)(row),
      line: word(row + EDGE.line),
      column: word(row + EDGE.column),
      names: names.slice(start, start + word(row + EDGE.count)),
      isTest: word(row + EDGE.test) === IN_TEST,
    };
  };

const exportsIn =
  ({ word, text, file }: Reader) =>
  (table: Table): Graph["exports"] =>
    pipe(
      rowsOf(table),
      Arr.groupBy((row) => Option.getOrElse(file(row + EXPORT.file), () => "")),
      Rec.map(
        Rec.fromIterableWith((row) => [text(row + EXPORT.name), word(row + EXPORT.component)]),
      ),
    );

const problemAt =
  ({ word, text }: Reader) =>
  (row: number): Finding => ({
    rule: text(row + PROBLEM.rule),
    file: text(row + PROBLEM.file),
    line: word(row + PROBLEM.line),
    column: word(row + PROBLEM.column),
    message: text(row + PROBLEM.message),
  });

/** @stability experimental */
export const decodeGraph =
  (files: readonly string[]) =>
  (words: Uint32Array): Collected => {
    const word = wordAt(words);
    const edges = { start: HEADER_WORDS, count: word(HEADER.edges), width: EDGE_WORDS };
    const names = { start: endOf(edges), count: word(HEADER.names), width: NAME_WORDS };
    const exports = { start: endOf(names), count: word(HEADER.exports), width: EXPORT_WORDS };
    const tests = { start: endOf(exports), count: word(HEADER.tests), width: TEST_WORDS };
    const problems = { start: endOf(tests), count: word(HEADER.problems), width: PROBLEM_WORDS };
    const strings = stringsAt(words, endOf(problems));
    const reader: Reader = {
      word,
      text: (at) => strings(word(at)),
      file: (at) => Arr.get(files, word(at)),
    };
    const taken = pipe(rowsOf(names), Arr.map(nameAt(reader)));
    return {
      edges: pipe(rowsOf(edges), Arr.map(edgeAt(reader, taken))),
      exports: exportsIn(reader)(exports),
      tests: pipe(rowsOf(tests), Arr.map(reader.file), Arr.getSomes),
      problems: pipe(rowsOf(problems), Arr.map(problemAt(reader))),
    };
  };
