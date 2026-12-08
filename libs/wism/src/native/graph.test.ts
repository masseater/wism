import { Array as Arr, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import { decodeGraph, decodeNotUtf8 } from "./graph.ts";

/**
 * Bytes in one 32-bit word of the encoded graph buffer.
 * @hime5 wism.test.graph.word
 */
const WORD = 4;

/**
 * Starting byte offset of the first string in the encoded string table.
 * @hime5 wism.test.graph.padding
 */
const PADDING = 0;

/** Numeric fields of one encoded import edge as the native addon writes them. */
interface Words {
  readonly from: number;
  readonly kind: number;
  readonly target: number;
  readonly specifier: number;
  readonly line: number;
  readonly column: number;
  readonly wildcard: number;
}

/** Flattens an edge into the word order of the encoded buffer. */
const wordsOf = (edge: Words): readonly number[] => [
  edge.from,
  edge.kind,
  edge.target,
  edge.specifier,
  edge.line,
  edge.column,
  edge.wildcard,
];

/**
 * Encodes edges, strings and non-UTF-8 file indexes into the buffer layout the native graph decoder
 * reads.
 */
const encode = (
  edges: readonly Words[],
  strings: readonly string[],
  notUtf8: readonly number[] = [],
): Uint32Array => {
  const encoder = new TextEncoder();
  const bytes = pipe(
    strings,
    Arr.map((text) => encoder.encode(text)),
  );
  const spans = pipe(
    bytes,
    Arr.scan(PADDING, (offset, chunk) => offset + chunk.length),
    Arr.zip(bytes),
    Arr.flatMap(([offset, chunk]) => [offset, chunk.length]),
  );
  const blob = Uint8Array.from(
    pipe(
      bytes,
      Arr.flatMap((chunk) => [...chunk]),
    ),
  );
  const padded = new Uint8Array(Math.ceil(blob.length / WORD) * WORD);
  padded.set(blob);
  return Uint32Array.from([
    edges.length,
    strings.length,
    blob.length,
    notUtf8.length,
    ...pipe(edges, Arr.flatMap(wordsOf)),
    ...spans,
    ...new Uint32Array(padded.buffer),
    ...notUtf8,
  ]);
};

test("decodes file and module edges with their positions", () => {
  const words = encode(
    [
      { from: 1, kind: 0, target: 0, specifier: 1, line: 3, column: 15, wildcard: 1 },
      { from: 0, kind: 1, target: 2, specifier: 3, line: 1, column: 5, wildcard: 0 },
    ],
    [
      "src/entities/job/index.ts",
      "../entities/job/index.ts",
      "entities::note",
      "crate::entities::note",
    ],
  );

  expect(decodeGraph(["src/lib.rs", "src/app/index.ts"])(words)).toStrictEqual([
    {
      from: "src/app/index.ts",
      specifier: "../entities/job/index.ts",
      target: { type: "file", value: "src/entities/job/index.ts" },
      line: 3,
      column: 15,
      wildcard: true,
    },
    {
      from: "src/lib.rs",
      specifier: "crate::entities::note",
      target: { type: "module", value: ["entities", "note"] },
      line: 1,
      column: 5,
      wildcard: false,
    },
  ]);
});

test("decodes non-ASCII paths", () => {
  const words = encode(
    [{ from: 0, kind: 0, target: 0, specifier: 0, line: 1, column: 1, wildcard: 0 }],
    ["docs/読み.md"],
  );

  expect(
    pipe(
      decodeGraph(["README.md"])(words),
      Arr.map(({ target }) => target),
    ),
  ).toStrictEqual([{ type: "file", value: "docs/読み.md" }]);
});

test("decodes a graph without edges", () => {
  expect(decodeGraph(["a.ts"])(encode([], []))).toStrictEqual([]);
});

/**
 * Index of the second file, marked as not UTF-8 in the decoding test.
 * @hime5 wism.test.graph.second
 */
const SECOND = 1;

test("decodes the files that are not UTF-8 after the strings", () => {
  const words = encode([], ["abcde"], [SECOND]);

  expect(decodeNotUtf8(["a.ts", "b.ts"])(words)).toStrictEqual(["b.ts"]);
  expect(decodeNotUtf8(["a.ts"])(encode([], ["abcde"]))).toStrictEqual([]);
});
