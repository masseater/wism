import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { array, boolean, constantFrom, nat, oneof, record, string, subarray } from "fast-check";

import type { GraphEdge } from "#/rule/index.ts";

import { decodeGraph, decodeNotUtf8 } from "./graph.ts";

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

/** @hime5 wism.test.graph.edges */
const EDGES = "edges";

/** @hime5 wism.test.graph.not-utf8 */
const NOT_UTF8 = "not UTF-8";

/** @hime5 wism.test.graph.files */
const FILES: readonly string[] = ["src/app/index.ts", "src/lib.rs", "docs/読み.md", "a.ts"];

/** @hime5 wism.test.graph.kinds */
const KINDS = { file: 0, module: 1 } as const;

/** @hime5 wism.test.graph.plan */
interface Plan {
  readonly edges: readonly GraphEdge[];
  readonly notUtf8: readonly string[];
}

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

const edgeWords = (edge: GraphEdge, index: number): readonly number[] => [
  positionOf(edge.from),
  KINDS[edge.target.type],
  index + index,
  index + index + ONE,
  edge.line,
  edge.column,
  Number(edge.wildcard),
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

const encoded = ({ edges, notUtf8 }: Plan): Uint32Array => {
  const encoder = new TextEncoder();
  const chunks = pipe(
    edges,
    Arr.flatMap((edge) => [textOf(edge), edge.specifier]),
    Arr.map((text) => encoder.encode(text)),
  );
  const spans = spansOf(chunks);
  const { length: size } = pipe(chunks, Arr.flatMap(bytesOf));
  return Uint32Array.from([
    edges.length,
    chunks.length,
    size,
    notUtf8.length,
    ...pipe(edges, Arr.flatMap(edgeWords)),
    ...spans,
    ...packed(chunks),
    ...pipe(notUtf8, Arr.map(positionOf)),
  ]);
};

/** @hime5 wism.test.graph.name-arbitrary */
const name = constantFrom("entities", "note", "Token", "読み");

/** @hime5 wism.test.graph.target-arbitrary */
const target = oneof(
  record({ type: constantFrom("file" as const), value: string({ unit: "grapheme" }) }),
  record({ type: constantFrom("module" as const), value: array(name, { minLength: 1 }) }),
);

/** @hime5 wism.test.graph.edge-arbitrary */
const edge = record({
  from: constantFrom(...FILES),
  specifier: string({ unit: "grapheme" }),
  target,
  line: nat(),
  column: nat(),
  wildcard: boolean(),
});

/** @hime5 wism.test.graph.plan-arbitrary */
const plan = record({
  edges: array(edge, { maxLength: 6 }),
  notUtf8: subarray([...FILES]),
});

oracleProperty({
  id: "wism.graph.decode",
  owns: ["src/native/graph.ts#decodeGraph", "src/native/graph.ts#decodeNotUtf8"],
  law: {
    statement:
      "decodeGraph and decodeNotUtf8 read back every edge and every file that is not UTF-8 from the words that the addon writes, in the order they were written.",
    authority: "libs/wism/AGENTS.md, one graph handed to TypeScript as one Uint32Array",
    limits:
      "Evaluated on up to six edges between four files. The words come from an encoder of the test, and lint.boundary.test.ts reads those of the addon.",
  },
  histories: {
    arbitrary: plan,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (written: Plan) => written,
  driver: (written: Plan, observe) => {
    const words = encoded(written);
    observe(EDGES, decodeGraph(FILES)(words));
    observe(NOT_UTF8, decodeNotUtf8(FILES)(words));
  },
  check: (_written, observations, expected) =>
    differs(EDGES, "every edge", observedAt(observations, EDGES), expected.edges) ??
    differs(NOT_UTF8, "every file", observedAt(observations, NOT_UTF8), expected.notUtf8) ??
    pass,
});
