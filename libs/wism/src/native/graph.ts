import type { mergeOutcomes } from "@r_masseater/vpa";
import { stringWords, wordBytes, spanText, wordAt } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import type { GraphEdge, ImportTarget, Rule } from "#/rule/index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Modules = Parameters<Rule["check"]>[0]["modules"];

/** @hime5 wism.graph.header */
const HEADER = { edges: 0, modules: 1, problems: 2, strings: 3 } as const;

/** @hime5 wism.graph.header-words */
const HEADER_WORDS = 4;

/** @hime5 wism.graph.edge */
const EDGE = {
  from: 0,
  kind: 1,
  target: 2,
  file: 3,
  specifier: 4,
  line: 5,
  column: 6,
  wildcard: 7,
} as const;

/** @hime5 wism.graph.edge-words */
const EDGE_WORDS = 8;

/** @hime5 wism.graph.module */
const MODULE = { file: 0, name: 1 } as const;

/** @hime5 wism.graph.module-words */
const MODULE_WORDS = 2;

/** @hime5 wism.graph.problem */
const PROBLEM = { file: 0, rule: 1, line: 2, column: 3, message: 4 } as const;

/** @hime5 wism.graph.problem-words */
const PROBLEM_WORDS = 5;

/** @hime5 wism.graph.utf8 */
const UTF8 = "utf8";

/** @hime5 wism.graph.byte */
const BYTE = 1;

/** @hime5 wism.graph.module-kind */
const MODULE_KIND = 1;

/** @hime5 wism.graph.wildcard */
const WILDCARD = 1;

/** @hime5 wism.graph.module-separator */
const MODULE_SEPARATOR = "::";

/**
 * @hime5 wism.graph.collected
 * @stability experimental
 */
export interface Collected {
  readonly edges: readonly GraphEdge[];
  readonly modules: Modules;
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

const targetOf = (kind: number, value: string, file: Option.Option<string>): ImportTarget => {
  if (kind !== MODULE_KIND) {
    return { type: "file", value };
  }
  return Option.match(file, {
    onNone: () => ({ type: "module", value: namesOf(value) }),
    onSome: (found) => ({ type: "module", value: namesOf(value), file: found }),
  });
};

/** @hime5 wism.graph.reader */
interface Reader {
  readonly word: (at: number) => number;
  readonly text: (at: number) => string;
  readonly file: (at: number) => Option.Option<string>;
}

const edgeAt =
  ({ word, text, file }: Reader) =>
  (row: number): GraphEdge => ({
    from: Option.getOrElse(file(row + EDGE.from), () => ""),
    specifier: text(row + EDGE.specifier),
    target: targetOf(word(row + EDGE.kind), text(row + EDGE.target), file(row + EDGE.file)),
    line: word(row + EDGE.line),
    column: word(row + EDGE.column),
    wildcard: word(row + EDGE.wildcard) === WILDCARD,
  });

const moduleAt =
  ({ text, file }: Reader) =>
  (row: number): Option.Option<readonly [string, readonly string[]]> =>
    Option.map(file(row + MODULE.file), (path) => [path, namesOf(text(row + MODULE.name))]);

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
    const modules = { start: endOf(edges), count: word(HEADER.modules), width: MODULE_WORDS };
    const problems = { start: endOf(modules), count: word(HEADER.problems), width: PROBLEM_WORDS };
    const strings = stringsAt(words, endOf(problems));
    const reader: Reader = {
      word,
      text: (at) => strings(word(at)),
      file: (at) => Arr.get(files, word(at)),
    };
    return {
      edges: pipe(rowsOf(edges), Arr.map(edgeAt(reader))),
      modules: pipe(rowsOf(modules), Arr.map(moduleAt(reader)), Arr.getSomes, Rec.fromEntries),
      problems: pipe(rowsOf(problems), Arr.map(problemAt(reader))),
    };
  };
