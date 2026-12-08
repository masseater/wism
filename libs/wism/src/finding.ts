/** A structure problem placed at a file, line and column, with the rule that found it. */
export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
}

/**
 * Line and column of a finding that concerns a whole file.
 * @hime5 wism.finding.first
 */
const FIRST = 1;

/** A structure problem about a whole file. */
export interface FileFinding {
  readonly path: string;
  readonly rule: string;
  readonly message: string;
}

/** Places a finding about a whole file at its start. */
export const atFile = ({ path, rule, message }: FileFinding): Finding => ({
  path,
  line: FIRST,
  column: FIRST,
  rule,
  message,
});
