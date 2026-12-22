import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, pipe } from "effect";
import type { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import type { Rule } from "#/rule/index.ts";

import { runScriptRules } from "./run-rules.ts";

type RuleContext = Parameters<Rule["check"]>[0];

type ActiveRule<Given> = Omit<
  Effect.Success<ReturnType<ReturnType<typeof defineLinter>["resolve"]>>[number],
  "rule"
> &
  Readonly<{ rule: Given }>;

/** @hime5 wism.test.run.graph */
const graph = {
  root: "/repo",
  files: ["a.ts", "b.ts"],
  edges: [],
};

const ruleOf = (id: string, check: (context: RuleContext) => void): ActiveRule<Rule> => ({
  id,
  rule: { meta: { description: id }, check },
  options: { limit: 1 },
});

test("turns each report into a finding of the rule", () => {
  const seen: RuleContext[] = [];
  const findings = runScriptRules([
    ruleOf("local/every-file", (context) => {
      seen.push(context);
      for (const file of context.files) {
        context.report({ path: file, message: `saw ${file}` });
      }
    }),
    ruleOf("local/placed", ({ report }) => {
      report({ path: "b.ts", line: 3, column: 7, message: "placed" });
    }),
  ])(graph);

  expect(findings).toStrictEqual([
    { rule: "local/every-file", file: "a.ts", line: 1, column: 1, message: "saw a.ts" },
    { rule: "local/every-file", file: "b.ts", line: 1, column: 1, message: "saw b.ts" },
    { rule: "local/placed", file: "b.ts", line: 3, column: 7, message: "placed" },
  ]);
  expect(
    pipe(
      seen,
      Arr.map(({ files, options }) => ({ files, options })),
    ),
  ).toStrictEqual([{ files: ["a.ts", "b.ts"], options: { limit: 1 } }]);
});

test("returns nothing without rules", () => {
  expect(runScriptRules([])(graph)).toStrictEqual([]);
});
