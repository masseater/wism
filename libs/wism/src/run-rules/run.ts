import { Array as Arr, Match, Option, pipe } from "effect";

import type { Diagnostic, GraphEdge, Report } from "#/config/index.ts";
import type { ScriptRule } from "#/rule/index.ts";

/**
 * Line and column a finding is placed at when its rule gives no position.
 * @hime5 wism.run.first
 */
const FIRST = 1;

/** Import graph script rules inspect: the files, the repository root and the import edges. */
export interface Graph {
  readonly files: readonly string[];
  readonly root: string;
  readonly edges: readonly GraphEdge[];
}

/** Severity a script rule's findings are printed with, treating anything but warn as an error. */
const severityOf = (rule: ScriptRule): Diagnostic["severity"] =>
  Match.value(rule.setting.severity).pipe(
    Match.when("warn", () => "warn" as const),
    Match.orElse(() => "error" as const),
  );

/** Turns a script rule's report into a diagnostic with a position, rule id and severity. */
const diagnosticOf =
  (rule: ScriptRule) =>
  (report: Report): Diagnostic => ({
    path: report.path,
    line: Option.getOrElse(Option.fromNullishOr(report.line), () => FIRST),
    column: Option.getOrElse(Option.fromNullishOr(report.column), () => FIRST),
    rule: rule.id,
    message: report.message,
    severity: severityOf(rule),
  });

/** Runs one script rule over the graph and collects its findings. */
const runOne =
  (graph: Graph) =>
  (rule: ScriptRule): readonly Diagnostic[] => {
    const reports: Report[] = [];
    rule.rule.check({
      ...graph,
      options: rule.setting.options,
      report: (report) => {
        reports.push(report);
      },
    });
    return pipe(reports, Arr.map(diagnosticOf(rule)));
  };

/** Runs every script rule over the import graph and gathers their findings. */
export const runScriptRules =
  (rules: readonly ScriptRule[]) =>
  (graph: Graph): readonly Diagnostic[] =>
    pipe(rules, Arr.flatMap(runOne(graph)));
