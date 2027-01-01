import { isNativeRule } from "@r_masseater/vpa-lintframe";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { checkNative } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Schema, pipe } from "effect";

import { collectGraph } from "#/native/index.ts";
import type { Finding, Rule, ToolError } from "#/rule.ts";

import { runRules } from "./run-rules.ts";

/** @hime5 wism.lint.own-settings */
export const OwnSettings = Schema.Struct({
  settings: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

type Lint = Parameters<typeof defineLinter<Rule, typeof OwnSettings.fields>>[0]["lint"];

type LintCall = Parameters<Lint>[0];

type LintGroup = LintCall["groups"][number];

type Active = LintGroup["rules"][number];

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];

const isNative = (active: Active): active is Active & Readonly<{ rule: NativeRule }> =>
  isNativeRule(active.rule);

const isWritten = (active: Active): active is Active & Readonly<{ rule: Rule }> =>
  !isNativeRule(active.rule);

const lintGroup =
  ({ root, settings: { settings = {} } }: LintCall) =>
  ({ files, rules }: LintGroup): Effect.Effect<readonly Finding[], ToolError> =>
    Effect.gen(function* inGroup() {
      const { edges, exports, tests, problems } = yield* collectGraph(root, files);
      const graph = { files, edges, exports, tests, settings };
      const written = yield* runRules(pipe(rules, Arr.filter(isWritten)))({ root, ...graph });
      const checkRules = checkNative({ root, files: [], read: graph });
      const native = yield* checkRules(pipe(rules, Arr.filter(isNative)));
      return [...written, ...native.findings, ...problems];
    });

/** @stability experimental */
export const lint: Lint = (call) =>
  Effect.forEach(call.groups, lintGroup(call), { concurrency: 1 }).pipe(
    Effect.map((findings) => ({ findings: Arr.flatten(findings) })),
  );
