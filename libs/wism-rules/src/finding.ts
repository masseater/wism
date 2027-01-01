import { Array as Arr, Record as Rec, pipe } from "effect";

/** @hime5 wism.finding.finding */
export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
}

/** @hime5 wism.finding.first */
const FIRST = 1;

/** @hime5 wism.finding.file-finding */
export interface FileFinding {
  readonly file: string;
  readonly rule: string;
  readonly message: string;
}

export const atFile = ({ file, rule, message }: FileFinding): Finding => ({
  file,
  line: FIRST,
  column: FIRST,
  rule,
  message,
});

const keyOf = ({ rule, file, line, column, message }: Finding): string =>
  Arr.join([rule, file, String(line), String(column), message], "\n");

export const distinct = (findings: readonly Finding[]): readonly Finding[] =>
  pipe(findings, Rec.fromIterableBy(keyOf), Rec.values);
