import { callAddon, notUtf8, present, sortByPosition, traceparent } from "@r_masseater/lint-host";
import { Array as Arr, Effect, pipe } from "effect";

import type { Diagnostic, WismConfig } from "#/config/index.ts";
import { WismError, failedWith } from "#/errors.ts";
import { decodeGraph, decodeNotUtf8, native } from "#/native/index.ts";
import type { NativeOptions } from "#/native/index.ts";
import { resolve, unknownRules } from "#/rule/index.ts";
import { runScriptRules } from "#/run-rules/index.ts";

/**
 * What one wism run checks: the repository root, the files to read, and the optional configuration.
 */
export interface LintInput {
  readonly root: string;
  readonly files: readonly string[];
  readonly config?: WismConfig;
}

/**
 * Fails the run when the configuration enables rules that no loaded plugin defines, so typos do not
 * pass silently.
 */
const checkRules = (config: WismConfig): Effect.Effect<void, WismError> =>
  Arr.match(unknownRules(config), {
    onEmpty: () => Effect.void,
    onNonEmpty: (names) =>
      Effect.fail(
        WismError.make({
          message: `rules that no configured plugin defines: ${Arr.join(names, ", ")}. Name each rule plugin/rule.`,
        }),
      ),
  });

/**
 * Asks the native addon for the dependency graph between the files and the files that are not valid
 * UTF-8, within traced spans.
 */
const collectEdges = Effect.fn("wism.collect_edges")(function* collectEdges(input: LintInput) {
  const parent = yield* traceparent;
  const options: NativeOptions = present(parent, (value) => ({ traceparent: value }));
  const words = yield* callAddon({
    addon: native,
    name: "wism",
    files: input.files.length,
    call: (addon) => addon.collect(input.root, input.files, options),
    failWith: failedWith,
  });
  return yield* Effect.sync(() => ({
    edges: decodeGraph(input.files)(words),
    unreadable: decodeNotUtf8(input.files)(words),
  })).pipe(Effect.withSpan("wism.decode"));
});

/**
 * Runs every configured wism rule over the files' dependency graph and returns the findings sorted
 * by position.
 */
export const lint = Effect.fn("wism.lint")(function* lint(input: LintInput) {
  const config = input.config ?? {};
  yield* checkRules(config);
  const rules = resolve(config);
  if (Arr.isReadonlyArrayEmpty(rules)) {
    return [];
  }
  const { edges, unreadable } = yield* collectEdges(input);
  const found = yield* Effect.sync(() =>
    runScriptRules(rules)({ root: input.root, files: input.files, edges }),
  ).pipe(Effect.withSpan("wism.script_rules", { attributes: { "wism.edges": edges.length } }));
  const unread = pipe(unreadable, Arr.map(notUtf8("wism")));
  return sortByPosition<Diagnostic>([...found, ...unread]);
});
