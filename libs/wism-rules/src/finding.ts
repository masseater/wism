import { Array as Arr, Order, Record as Rec, pipe } from "effect";

import type { Edge } from "./graph.ts";

/** @hime5 wism-rules.finding.finding */
export interface Finding {
  readonly file: string;
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

export const atEdge = ({ from, line, column }: Edge, message: string): Finding => ({
  file: from,
  line,
  column,
  message,
});

export const listed = (names: readonly string[]): string =>
  pipe(names, Arr.sortBy(Order.String), Arr.join(", "));

const keyOf = ({ file, line, column, message }: Finding): string =>
  Arr.join([file, String(line), String(column), message], "\n");

export const distinct = (findings: readonly Finding[]): readonly Finding[] =>
  pipe(findings, Rec.fromIterableBy(keyOf), Rec.values);
