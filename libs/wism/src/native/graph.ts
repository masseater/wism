import { STRING_WORDS, WORD, spanText, wordAt } from "@r_masseater/lint-host";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { GraphEdge, ImportTarget } from "#/config/index.ts";

/** @hime5 wism.graph.header-words Count of words at the start of the native graph buffer that hold section counts. */
const HEADER_WORDS = 4;

/** @hime5 wism.graph.edge-words Count of words each import edge takes in the native graph buffer. */
const EDGE_WORDS = 7;

/** @hime5 wism.graph.utf8 Encoding the string blob of the native graph buffer is decoded with. */
const UTF8 = "utf8";

/** @hime5 wism.graph.byte Unit string spans in the native graph buffer are measured in. */
const BYTE = 1;

/** @hime5 wism.graph.header Positions of the edge, string, blob and non-UTF-8 counts in the buffer header. */
const HEADER = { edges: 0, strings: 1, blob: 2, notUtf8: 3 } as const;

/** @hime5 wism.graph.field Offsets of each property within an encoded import edge. */
const FIELD = {
  from: 0,
  kind: 1,
  target: 2,
  specifier: 3,
  line: 4,
  column: 5,
  wildcard: 6,
} as const;

/** @hime5 wism.graph.module-kind Kind code of an edge that targets a module path rather than a file. */
const MODULE = 1;

/** @hime5 wism.graph.wildcard Flag value marking an edge that imports with a wildcard. */
const WILDCARD = 1;

/** @hime5 wism.graph.module-separator Separator between segments of a module path in an encoded target. */
const MODULE_SEPARATOR = "::";

const spansStart = (words: Uint32Array): number =>
  HEADER_WORDS + wordAt(words)(HEADER.edges) * EDGE_WORDS;

const stringsOf = (words: Uint32Array): ((index: number) => string) => {
  const spans = spansStart(words);
  const blob = new Uint8Array(
    words.buffer,
    words.byteOffset + (spans + wordAt(words)(HEADER.strings) * STRING_WORDS) * WORD,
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
      wordAt(words)(HEADER.strings) * STRING_WORDS +
      Math.ceil(wordAt(words)(HEADER.blob) / WORD);
    const count = wordAt(words)(HEADER.notUtf8);
    return pipe(
      Arr.makeBy(count, (index) => wordAt(words)(start + index)),
      Arr.take(count),
      Arr.flatMap((position) => Option.toArray(Arr.get(files, position))),
    );
  };
