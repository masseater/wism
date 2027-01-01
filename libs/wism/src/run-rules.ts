import { runningRule } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { ActiveRule, Finding, Graph, Report, RuleContext, ToolError } from "#/rule/index.ts";

/** @hime5 wism.run.start */
const START = 1;

const findingOf =
  (rule: string) =>
  (report: Report): Finding => ({
    ...report,
    rule,
    line: Option.getOrElse(Option.fromNullishOr(report.line), () => START),
    column: Option.getOrElse(Option.fromNullishOr(report.column), () => START),
  });

const checked = <Options>(
  { rule }: ActiveRule<Options>,
  context: RuleContext<Options>,
): Effect.Effect<void, string> =>
  Effect.suspend(() => {
    const result = rule.check(context);
    if (Effect.isEffect(result)) {
      return result;
    }
    return Effect.void;
  });

const runOne =
  (graph: Graph) =>
  <Options>(active: ActiveRule<Options>): Effect.Effect<readonly Finding[], ToolError> => {
    const reports: Report[] = [];
    const context: RuleContext<Options> = {
      ...graph,
      options: active.options,
      report: (report) => {
        reports.push(report);
      },
    };
    return checked(active, context).pipe(
      runningRule({ id: active.id }),
      Effect.map(() => pipe(reports, Arr.map(findingOf(active.id)))),
      Effect.withSpan("wism.rule", { attributes: { "wism.rule.id": active.id } }),
    );
  };

/** @stability experimental */
export const runRules =
  <Options>(rules: readonly ActiveRule<Options>[]) =>
  (graph: Graph): Effect.Effect<readonly Finding[], ToolError> =>
    Effect.forEach(rules, runOne(graph), { concurrency: "unbounded" }).pipe(
      Effect.map(Arr.flatten),
      Effect.withSpan("wism.typescript_rules", {
        attributes: { "wism.edges": graph.edges.length },
      }),
    );
