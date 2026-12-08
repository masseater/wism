import { Array as Arr, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import type { RuleContext } from "#/config/index.ts";
import type { ScriptRule } from "#/rule/index.ts";

import { runScriptRules } from "./run.ts";

/**
 * Import graph of two files without edges that the script rules run against.
 * @hime5 wism.test.run.graph
 */
const graph = {
  root: "/repo",
  files: ["a.ts", "b.ts"],
  edges: [],
};

/** Builds a resolved script rule with a severity and a check, configured with a limit option. */
const ruleOf = (
  id: string,
  severity: ScriptRule["setting"]["severity"],
  check: (context: RuleContext) => void,
): ScriptRule => ({
  id,
  rule: { meta: { description: id }, check },
  setting: { severity, options: { limit: 1 } },
});

test("turns each report into a diagnostic of the rule", () => {
  const seen: RuleContext[] = [];
  const diagnostics = runScriptRules([
    ruleOf("local/every-file", "warn", (context) => {
      seen.push(context);
      for (const file of context.files) {
        context.report({ path: file, message: `saw ${file}` });
      }
    }),
    ruleOf("local/placed", "error", ({ report }) => {
      report({ path: "b.ts", line: 3, column: 7, message: "placed" });
    }),
  ])(graph);

  expect(diagnostics).toStrictEqual([
    {
      path: "a.ts",
      line: 1,
      column: 1,
      rule: "local/every-file",
      message: "saw a.ts",
      severity: "warn",
    },
    {
      path: "b.ts",
      line: 1,
      column: 1,
      rule: "local/every-file",
      message: "saw b.ts",
      severity: "warn",
    },
    {
      path: "b.ts",
      line: 3,
      column: 7,
      rule: "local/placed",
      message: "placed",
      severity: "error",
    },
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
