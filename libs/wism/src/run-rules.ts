import type { Finding } from "@r_masseater/vpa";
import type { ActiveRule } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Option, pipe } from "effect";

import type { GraphEdge, Report, Rule } from "#/rule/index.ts";

/** @hime5 wism.run.first */
const FIRST = 1;

/** @hime5 wism.run.graph */
export interface Graph {
  readonly files: readonly string[];
  readonly root: string;
  readonly edges: readonly GraphEdge[];
}

const findingOf =
  (rule: ActiveRule<Rule>) =>
  (report: Report): Finding => ({
    rule: rule.id,
    file: report.path,
    line: Option.getOrElse(Option.fromNullishOr(report.line), () => FIRST),
    column: Option.getOrElse(Option.fromNullishOr(report.column), () => FIRST),
    message: report.message,
  });

const runOne =
  (graph: Graph) =>
  (active: ActiveRule<Rule>): readonly Finding[] => {
    const reports: Report[] = [];
    active.rule.check({
      ...graph,
      options: active.options,
      report: (report) => {
        reports.push(report);
      },
    });
    return pipe(reports, Arr.map(findingOf(active)));
  };

/** @stability experimental */
export const runScriptRules =
  (rules: readonly ActiveRule<Rule>[]) =>
  (graph: Graph): readonly Finding[] =>
    pipe(rules, Arr.flatMap(runOne(graph)));
