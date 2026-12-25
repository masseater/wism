import { Array as Arr, Record as Rec, pipe } from "effect";

/** @hime5 wism.finding.finding */
export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
}

/** @hime5 wism.finding.first */
const FIRST = 1;

/** @hime5 wism.finding.file-finding */
export interface FileFinding {
  readonly path: string;
  readonly rule: string;
  readonly message: string;
}

export const atFile = ({ path, rule, message }: FileFinding): Finding => ({
  path,
  line: FIRST,
  column: FIRST,
  rule,
  message,
});

const keyOf = ({ rule, path, line, column, message }: Finding): string =>
  Arr.join([rule, path, String(line), String(column), message], "\n");

export const distinct = (findings: readonly Finding[]): readonly Finding[] =>
  pipe(findings, Rec.fromIterableBy(keyOf), Rec.values);
