import type { mergeOutcomes } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Option, pipe } from "effect";
import type { Effect } from "effect";

import type { GraphEdge, Report, Rule } from "#/rule/index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ActiveRule<Given> = Omit<
  Effect.Success<ReturnType<ReturnType<typeof defineLinter>["resolve"]>>[number],
  "rule"
> &
  Readonly<{ rule: Given }>;

/** @hime5 wism.run.first */
const FIRST = 1;

/** @hime5 wism.run.graph */
export interface Graph {
  readonly files: readonly string[];
  readonly root: string;
  readonly edges: readonly GraphEdge[];
}

const writtenFix = ({ fix }: Report): Pick<Finding, "fix"> =>
  pipe(
    Option.fromUndefinedOr(fix),
    Option.map((given) => ({ fix: given })),
    Option.getOrElse(() => ({})),
  );

const findingOf =
  (rule: ActiveRule<Rule>) =>
  (report: Report): Finding => ({
    rule: rule.id,
    file: report.path,
    line: Option.getOrElse(Option.fromNullishOr(report.line), () => FIRST),
    column: Option.getOrElse(Option.fromNullishOr(report.column), () => FIRST),
    message: report.message,
    ...writtenFix(report),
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
