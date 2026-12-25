import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { isNativeRule } from "@r_masseater/vpa-lintframe";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { callAddon, checkNative, traceparent } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { failedWith } from "#/errors.ts";
import { decodeGraph, native } from "#/native/index.ts";
import type { NativeOptions } from "#/native/index.ts";
import type { Rule } from "#/rule/index.ts";

import { runScriptRules } from "./run-rules.ts";
import type { OwnSchema } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type LintCall = Parameters<
  Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"]
>[0];

type LintGroup = LintCall["groups"][number];

type Active = LintGroup["rules"][number];

type ActiveRule<Given> = Omit<Active, "rule"> & Readonly<{ rule: Given }>;

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const optionsOf = (parent: Option.Option<string>): NativeOptions =>
  Option.match(parent, {
    onNone: () => ({}),
    onSome: (value) => ({ traceparent: value }),
  });

const collectGraph = Effect.fn(function* collectGraph(root: string, files: readonly string[]) {
  const parent = yield* traceparent;
  const options = optionsOf(parent);
  const words = yield* callAddon({
    addon: native,
    name: "wism",
    files: files.length,
    call: (addon) => addon.collect(root, files, options),
    failWith: failedWith,
  });
  return yield* Effect.sync(() => decodeGraph(files)(words)).pipe(Effect.withSpan("wism.decode"));
});

const lintGroup =
  ({ root, settings: { settings = {} } }: LintCall) =>
  ({ files, rules }: LintGroup): Effect.Effect<readonly Finding[], ToolError> =>
    Effect.gen(function* inGroup() {
      const { edges, modules, problems } = yield* collectGraph(root, files);
      const graph = { files, edges, modules, settings };
      const runScripts = runScriptRules(pipe(rules, Arr.filter(isScript)));
      const scripts = yield* runScripts({ root, ...graph }).pipe(
        Effect.withSpan("wism.script_rules", { attributes: { "wism.edges": edges.length } }),
      );
      const checkRules = checkNative({ root, files: [], read: graph });
      const natives = yield* checkRules(pipe(rules, Arr.filter(isNative)));
      return [...scripts, ...natives, ...problems];
    });

/** @stability experimental */
export const lint = (call: LintCall): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.forEach(call.groups, lintGroup(call), { concurrency: 1 }).pipe(Effect.map(Arr.flatten));
