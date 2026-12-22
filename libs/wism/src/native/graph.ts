import { stringWords, wordBytes, spanText, wordAt } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { GraphEdge, ImportTarget } from "#/rule/index.ts";

/** @hime5 wism.graph.header-words */
const HEADER_WORDS = 4;

/** @hime5 wism.graph.edge-words */
const EDGE_WORDS = 7;

/** @hime5 wism.graph.utf8 */
const UTF8 = "utf8";

/** @hime5 wism.graph.byte */
const BYTE = 1;

/** @hime5 wism.graph.header */
const HEADER = { edges: 0, strings: 1, blob: 2, notUtf8: 3 } as const;

/** @hime5 wism.graph.field */
const FIELD = {
  from: 0,
  kind: 1,
  target: 2,
  specifier: 3,
  line: 4,
  column: 5,
  wildcard: 6,
} as const;

/** @hime5 wism.graph.module-kind */
const MODULE = 1;

/** @hime5 wism.graph.wildcard */
const WILDCARD = 1;

/** @hime5 wism.graph.module-separator */
const MODULE_SEPARATOR = "::";

const spansStart = (words: Uint32Array): number =>
  HEADER_WORDS + wordAt(words)(HEADER.edges) * EDGE_WORDS;

const stringsOf = (words: Uint32Array): ((index: number) => string) => {
  const spans = spansStart(words);
  const blob = new Uint8Array(
    words.buffer,
    words.byteOffset + (spans + wordAt(words)(HEADER.strings) * stringWords()) * wordBytes(),
  );
  return spanText(words)(blob, UTF8)(spans, BYTE);
};

const targetOf = (kind: number, value: string): ImportTarget => {
  if (kind === MODULE) {
    return { type: "module", value: Str.split(value, MODULE_SEPARATOR) };
  }
  return { type: "file", value };
};

export const decodeGraph =
  (files: readonly string[]) =>
  (words: Uint32Array): readonly GraphEdge[] => {
    const text = stringsOf(words);
    const field = (base: number, name: keyof typeof FIELD): number =>
      wordAt(words)(base + FIELD[name]);
    const count = wordAt(words)(HEADER.edges);
    return pipe(
      Arr.makeBy(count, (index) => HEADER_WORDS + index * EDGE_WORDS),
      Arr.take(count),
      Arr.map((base): GraphEdge => ({
        from: Option.getOrElse(Arr.get(files, field(base, "from")), () => ""),
        specifier: text(field(base, "specifier")),
        target: targetOf(field(base, "kind"), text(field(base, "target"))),
        line: field(base, "line"),
        column: field(base, "column"),
        wildcard: field(base, "wildcard") === WILDCARD,
      })),
    );
  };

export const decodeNotUtf8 =
  (files: readonly string[]) =>
  (words: Uint32Array): readonly string[] => {
    const start =
      spansStart(words) +
      wordAt(words)(HEADER.strings) * stringWords() +
      Math.ceil(wordAt(words)(HEADER.blob) / wordBytes());
    const count = wordAt(words)(HEADER.notUtf8);
    return pipe(
      Arr.makeBy(count, (index) => wordAt(words)(start + index)),
      Arr.take(count),
      Arr.flatMap((position) => Option.toArray(Arr.get(files, position))),
    );
  };
