import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Cause, Effect, Option, pipe } from "effect";

import { failedWith } from "#/errors.ts";
import type { Report, Rule } from "#/rule/index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type RuleContext = Parameters<Rule["check"]>[0];

type ActiveRule<Given> = Omit<
  Effect.Success<ReturnType<ReturnType<typeof defineLinter>["resolve"]>>[number],
  "rule"
> &
  Readonly<{ rule: Given }>;

/** @hime5 wism.run.first */
const FIRST = 1;

type Graph = Omit<RuleContext, "options" | "report">;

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

const checked = ({ rule }: ActiveRule<Rule>, context: RuleContext): Effect.Effect<void> =>
  Effect.suspend(() => {
    const result = rule.check(context);
    if (Effect.isEffect(result)) {
      return result;
    }
    return Effect.void;
  });

const runOne =
  (graph: Graph) =>
  (active: ActiveRule<Rule>): Effect.Effect<readonly Finding[], ToolError> => {
    const reports: Report[] = [];
    const context: RuleContext = {
      ...graph,
      options: active.options,
      report: (report) => {
        reports.push(report);
      },
    };
    return checked(active, context).pipe(
      Effect.catchCause((cause) =>
        pipe(Cause.squash(cause), failedWith(`wism rule ${active.id}`), Effect.fail),
      ),
      Effect.map(() => pipe(reports, Arr.map(findingOf(active)))),
      Effect.withSpan("wism.rule", { attributes: { "wism.rule.id": active.id } }),
    );
  };

/** @stability experimental */
export const runScriptRules =
  (rules: readonly ActiveRule<Rule>[]) =>
  (graph: Graph): Effect.Effect<readonly Finding[], ToolError> =>
    Effect.forEach(rules, runOne(graph), { concurrency: "unbounded" }).pipe(
      Effect.map(Arr.flatten),
    );
