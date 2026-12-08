import type { Diagnostic } from "#/config/index.ts";

/** Prints a finding as one line with its location, severity, rule and message. */
export const format = (diagnostic: Diagnostic): string =>
  `${diagnostic.path}:${String(diagnostic.line)}:${String(diagnostic.column)} ${diagnostic.severity} ${diagnostic.rule} ${diagnostic.message}`;
