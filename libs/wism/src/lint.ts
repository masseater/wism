import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { isNativeRule } from "@r_masseater/vpa-lintframe";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { callAddon, checkNative, encodeInput, traceparent } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { failedWith } from "#/errors.ts";
import { decodeGraph, decodeNotUtf8, native } from "#/native/index.ts";
import type { NativeOptions } from "#/native/index.ts";
import type { GraphEdge, Rule } from "#/rule/index.ts";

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

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0]["rule"];

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const notUtf8 = (path: string): Finding => ({
  rule: "utf8",
  file: path,
  line: 1,
  column: 1,
  message: "The file is not valid UTF-8, so wism cannot read it",
});

const optionsOf = (parent: Option.Option<string>): NativeOptions =>
  Option.match(parent, {
    onNone: () => ({}),
    onSome: (value) => ({ traceparent: value }),
  });

const collectEdges = Effect.fn(function* collectEdges(root: string, files: readonly string[]) {
  const parent = yield* traceparent;
  const options = optionsOf(parent);
  const words = yield* callAddon({
    addon: native,
    name: "wism",
    files: files.length,
    call: (addon) => addon.collect(root, files, options),
    failWith: failedWith,
  });
  return yield* Effect.sync(() => ({
    edges: decodeGraph(files)(words),
    unreadable: decodeNotUtf8(files)(words),
  })).pipe(Effect.withSpan("wism.decode"));
});

const nativeFindings =
  (root: string, files: readonly string[], edges: readonly GraphEdge[]) =>
  (rules: readonly ActiveRule<NativeRule>[]): Effect.Effect<readonly Finding[], ToolError> =>
    Arr.match(rules, {
      onEmpty: () => Effect.succeed<readonly Finding[]>([]),
      onNonEmpty: () =>
        encodeInput({ root, files: [], read: { files, edges } }).pipe(
          Effect.flatMap((input) => Effect.forEach(rules, checkNative(input), { concurrency: 1 })),
          Effect.map(Arr.flatten),
        ),
    });

const lintGroup =
  (root: string) =>
  ({ files, rules }: LintGroup): Effect.Effect<readonly Finding[], ToolError> =>
    Effect.gen(function* inGroup() {
      const { edges, unreadable } = yield* collectEdges(root, files);
      const scripts = yield* Effect.sync(() =>
        runScriptRules(pipe(rules, Arr.filter(isScript)))({ root, files, edges }),
      ).pipe(Effect.withSpan("wism.script_rules", { attributes: { "wism.edges": edges.length } }));
      const natives = yield* nativeFindings(root, files, edges)(pipe(rules, Arr.filter(isNative)));
      return [...scripts, ...natives, ...pipe(unreadable, Arr.map(notUtf8))];
    });

/** @stability experimental */
export const lint = (call: LintCall): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.forEach(call.groups, lintGroup(call.root), { concurrency: 1 }).pipe(
    Effect.map(Arr.flatten),
  );
