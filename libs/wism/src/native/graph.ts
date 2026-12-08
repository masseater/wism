import { STRING_WORDS, WORD, spanText, wordAt } from "@r_masseater/lint-host";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { GraphEdge, ImportTarget } from "#/config/index.ts";

/**
 * Count of words at the start of the native graph buffer that hold section counts.
 * @hime5 wism.graph.header-words
 */
const HEADER_WORDS = 4;

/**
 * Count of words each import edge takes in the native graph buffer.
 * @hime5 wism.graph.edge-words
 */
const EDGE_WORDS = 7;

/**
 * Encoding the string blob of the native graph buffer is decoded with.
 * @hime5 wism.graph.utf8
 */
const UTF8 = "utf8";

/**
 * Unit string spans in the native graph buffer are measured in.
 * @hime5 wism.graph.byte
 */
const BYTE = 1;

/**
 * Positions of the edge, string, blob and non-UTF-8 counts in the buffer header.
 * @hime5 wism.graph.header
 */
const HEADER = { edges: 0, strings: 1, blob: 2, notUtf8: 3 } as const;

/**
 * Offsets of each property within an encoded import edge.
 * @hime5 wism.graph.field
 */
const FIELD = {
  from: 0,
  kind: 1,
  target: 2,
  specifier: 3,
  line: 4,
  column: 5,
  wildcard: 6,
} as const;

/**
 * Kind code of an edge that targets a module path rather than a file.
 * @hime5 wism.graph.module-kind
 */
const MODULE = 1;

/**
 * Flag value marking an edge that imports with a wildcard.
 * @hime5 wism.graph.wildcard
 */
const WILDCARD = 1;

/**
 * Separator between segments of a module path in an encoded target.
 * @hime5 wism.graph.module-separator
 */
const MODULE_SEPARATOR = "::";

/** Word where the string spans begin, after the header and all edges. */
const spansStart = (words: Uint32Array): number =>
  HEADER_WORDS + wordAt(words)(HEADER.edges) * EDGE_WORDS;

/** Builds a lookup from string index to text over the buffer's string blob. */
const stringsOf = (words: Uint32Array): ((index: number) => string) => {
  const spans = spansStart(words);
  const blob = new Uint8Array(
    words.buffer,
    words.byteOffset + (spans + wordAt(words)(HEADER.strings) * STRING_WORDS) * WORD,
  );
  return spanText(words)(blob, UTF8)(spans, BYTE);
};

/** Reads an edge target as a module path or a file, by its kind code. */
const targetOf = (kind: number, value: string): ImportTarget => {
  if (kind === MODULE) {
    return { type: "module", value: Str.split(value, MODULE_SEPARATOR) };
  }
  return { type: "file", value };
};

/** Decodes the import edges the native addon wrote into a word buffer. */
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

/** Reads which files the native addon could not decode as UTF-8. */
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
