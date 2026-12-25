import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { array, boolean, constantFrom, dictionary, nat, oneof, record, string } from "fast-check";

import type { GraphEdge } from "#/rule/index.ts";

import { decodeGraph } from "./graph.ts";
import type { Collected } from "./graph.ts";

/** @hime5 wism.test.graph.runs */
const RUNS = 200;

/** @hime5 wism.test.graph.one */
const ONE = 1;

/** @hime5 wism.test.graph.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 wism.test.graph.word */
const WORD = 4;

/** @hime5 wism.test.graph.start */
const START = 0;

/** @hime5 wism.test.graph.collected */
const COLLECTED = "collected";

/** @hime5 wism.test.graph.nowhere */
const NOWHERE = 4_294_967_295;

/** @hime5 wism.test.graph.files */
const FILES: readonly string[] = ["src/app/index.ts", "src/lib.rs", "docs/読み.md", "a.ts"];

/** @hime5 wism.test.graph.kinds */
const KINDS = { file: 0, module: 1 } as const;

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const positionOf = (file: string): number => FILES.indexOf(file);

const textOf = ({ target }: GraphEdge): string => {
  if (target.type === "file") {
    return target.value;
  }
  return Arr.join(target.value, "::");
};

const fileOf = ({ target }: GraphEdge): number => {
  if (target.type === "file") {
    return NOWHERE;
  }
  return Option.match(Option.fromUndefinedOr(target.file), {
    onNone: () => NOWHERE,
    onSome: positionOf,
  });
};

/** @hime5 wism.test.graph.texts */
interface Texts {
  readonly written: () => readonly Uint8Array[];
  readonly add: (text: string) => number;
}

const makeTexts = (): Texts => {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  return { written: () => chunks, add: (text) => chunks.push(encoder.encode(text)) - ONE };
};

const edgeWords =
  ({ add }: Texts) =>
  (edge: GraphEdge): readonly number[] => [
    positionOf(edge.from),
    KINDS[edge.target.type],
    add(textOf(edge)),
    fileOf(edge),
    add(edge.specifier),
    edge.line,
    edge.column,
    Number(edge.wildcard),
  ];

const moduleWords =
  ({ add }: Texts) =>
  ([file, names]: readonly [string, readonly string[]]): readonly number[] => [
    positionOf(file),
    add(Arr.join(names, "::")),
  ];

const problemWords =
  ({ add }: Texts) =>
  ({ file, rule, line, column, message }: Collected["problems"][number]): readonly number[] => [
    add(file),
    add(rule),
    line ?? ONE,
    column ?? ONE,
    add(message),
  ];

const spansOf = (chunks: readonly Uint8Array[]): readonly number[] => {
  const spans: number[] = [];
  let at = START;
  for (const { length } of chunks) {
    spans.push(at, length);
    at += length;
  }
  return spans;
};

const bytesOf = (chunk: Uint8Array): readonly number[] => [...chunk];

const packed = (chunks: readonly Uint8Array[]): Uint32Array => {
  const bytes = pipe(chunks, Arr.flatMap(bytesOf));
  const padded = new Uint8Array(Math.ceil(bytes.length / WORD) * WORD);
  padded.set(bytes);
  return new Uint32Array(padded.buffer);
};

const encoded = ({ edges, modules, problems }: Collected): Uint32Array => {
  const texts = makeTexts();
  const named = Rec.toEntries(modules);
  const rows = [
    ...pipe(edges, Arr.flatMap(edgeWords(texts))),
    ...pipe(named, Arr.flatMap(moduleWords(texts))),
    ...pipe(problems, Arr.flatMap(problemWords(texts))),
  ];
  const chunks = texts.written();
  return Uint32Array.from([
    edges.length,
    named.length,
    problems.length,
    chunks.length,
    ...rows,
    ...spansOf(chunks),
    ...packed(chunks),
  ]);
};

/** @hime5 wism.test.graph.name-arbitrary */
const name = constantFrom("entities", "note", "Token", "読み");

/** @hime5 wism.test.graph.file-arbitrary */
const file = constantFrom(...FILES);

/** @hime5 wism.test.graph.text-arbitrary */
const text = string({ unit: "grapheme" });

/** @hime5 wism.test.graph.module-arbitrary */
const moduleNames = array(name, { maxLength: 3 });

/** @hime5 wism.test.graph.target-arbitrary */
const target = oneof(
  record({ type: constantFrom("file" as const), value: text }),
  record(
    { type: constantFrom("module" as const), value: moduleNames, file },
    { requiredKeys: ["type", "value"] },
  ),
);

/** @hime5 wism.test.graph.edge-arbitrary */
const edge = record({
  from: file,
  specifier: text,
  target,
  line: nat(),
  column: nat(),
  wildcard: boolean(),
});

/** @hime5 wism.test.graph.problem-arbitrary */
const problem = record({
  rule: constantFrom("syntax", "utf8", "unreadable"),
  file: text,
  line: nat(),
  column: nat(),
  message: text,
});

/** @hime5 wism.test.graph.collected-arbitrary */
const collected = record({
  edges: array(edge, { maxLength: 6 }),
  modules: dictionary(file, moduleNames, { noNullPrototype: true }),
  problems: array(problem, { maxLength: 3 }),
});

oracleProperty({
  id: "wism.graph.decode",
  owns: ["src/native/graph.ts#decodeGraph"],
  law: {
    statement:
      "decodeGraph reads back every edge, every module name and every problem from the words that the addon writes, in the order they were written.",
    authority: "libs/wism/AGENTS.md, one graph handed to TypeScript as one Uint32Array",
    limits:
      "Evaluated on up to six edges and three problems between four files. The words come from an encoder of the test, and lint.boundary.test.ts reads those of the addon.",
  },
  histories: {
    arbitrary: collected,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (written: Collected) => written,
  driver: (written: Collected, observe) => {
    observe(COLLECTED, decodeGraph(FILES)(encoded(written)));
  },
  check: (_written, observations, expected) =>
    differs(COLLECTED, "the whole graph", observedAt(observations, COLLECTED), expected) ?? pass,
});
