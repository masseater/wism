import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import {
  Array as Arr,
  Effect,
  FileSystem,
  ManagedRuntime,
  Match,
  Path,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { constVoid } from "effect/Function";
import type { PlatformError } from "effect/PlatformError";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule } from "#/rule/index.ts";

import { lint } from "./index.ts";
import type { Diagnostic, GraphEdge, RuleContext, WismConfig, WismError } from "./index.ts";

/**
 * Node file system and path runtime shared by the wism lint tests.
 * @hime5 wism.test.lint.services
 */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/**
 * Trivial module source used for every script file in the fixtures.
 * @hime5 wism.test.lint.module-source
 */
const MODULE = "export const value = 1;\n";

/**
 * Config with no plugins and no rules.
 * @hime5 wism.test.lint.empty-config
 */
const NOTHING: WismConfig = {};

/** Writes files into a temporary repository and lints them with a config. */
const lintTree = (
  tree: Readonly<Record<string, string | Uint8Array>>,
  config: WismConfig = NOTHING,
): Effect.Effect<
  readonly Diagnostic[],
  WismError | PlatformError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function* fixture() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped();
    yield* Effect.forEach(
      Rec.toEntries(tree),
      ([name, text]) =>
        Effect.gen(function* write() {
          const file = path.join(root, name);
          yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true });
          yield* Match.value(text).pipe(
            Match.when(Predicate.isString, (written) => fileSystem.writeFileString(file, written)),
            Match.orElse((bytes) => fileSystem.writeFile(file, bytes)),
          );
        }),
      { concurrency: 1 },
    );
    const files = pipe(
      Rec.keys(tree),
      Arr.filter((name) => !Str.includes("node_modules/")(name)),
    );
    return yield* lint({ root, files, config });
  }).pipe(Effect.scoped);

test("runs plugin rules on the graph and follows rule severities", () =>
  Effect.gen(function* plugins() {
    const noJob = defineRule({
      meta: { description: "Nothing imports the job entity" },
      check: ({ edges, report }) => {
        for (const edge of edges) {
          if (Str.includes("job")(edge.specifier)) {
            report({ path: edge.from, line: edge.line, message: "imports job" });
          }
        }
      },
    });
    const diagnostics = yield* lintTree(
      {
        "libs/kit/package.json": `{ "name": "kit" }`,
        "libs/kit/kit.ts": MODULE,
        "libs/kit/src/app/index.ts": `import { job } from "../entities/job/index.ts";\nexport const app = job;\n`,
        "libs/kit/src/entities/job/index.ts": MODULE,
      },
      {
        plugins: { local: definePlugin({ rules: { "no-job": noJob, quiet: noJob } }) },
        rules: { "local/no-job": "warn", "local/quiet": "off" },
      },
    );

    expect(
      pipe(
        diagnostics,
        Arr.map(({ rule, severity }) => `${severity} ${rule}`),
      ),
    ).toStrictEqual(["warn local/no-job"]);
  }).pipe(services.runPromise));

/**
 * TypeScript and Rust workspaces whose imports make the expected graph.
 * @hime5 wism.test.lint.graph-tree
 */
const GRAPH_TREE: Readonly<Record<string, string>> = {
  "libs/kit/package.json": `{ "name": "kit" }`,
  "libs/kit/src/app/index.ts": `export * from "../entities/job/index.ts";\n`,
  "libs/kit/src/entities/job/index.ts": MODULE,
  "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
  "libs/core/src/features/sync.rs": "use crate::entities::note::Note;\n",
};

/**
 * Import edges rules must receive for the graph fixture, one to a file and one to a Rust module.
 * @hime5 wism.test.lint.graph-edges
 */
const GRAPH_EDGES: readonly GraphEdge[] = [
  {
    from: "libs/kit/src/app/index.ts",
    specifier: "../entities/job/index.ts",
    target: { type: "file", value: "libs/kit/src/entities/job/index.ts" },
    line: 1,
    column: 15,
    wildcard: true,
  },
  {
    from: "libs/core/src/features/sync.rs",
    specifier: "crate::entities::note::Note",
    target: { type: "module", value: ["entities", "note", "Note"] },
    line: 1,
    column: 5,
    wildcard: false,
  },
];

/** Config with one rule that passes its context to a callback, so the test can inspect it. */
const keeping = (keep: (context: RuleContext) => void): WismConfig => ({
  plugins: {
    local: definePlugin({
      rules: {
        see: defineRule({
          meta: { description: "Keeps the context" },
          check: keep,
        }),
      },
    }),
  },
  rules: { "local/see": ["warn", { depth: 1 }] },
});

test("hands plugin rules the root, files and edges", () =>
  Effect.gen(function* graph() {
    const seen: RuleContext[] = [];
    yield* lintTree(
      GRAPH_TREE,
      keeping((context) => {
        seen.push(context);
      }),
    );

    expect(
      pipe(
        seen,
        Arr.map(({ files, options }) => ({ files: files.length, options })),
      ),
    ).toStrictEqual([{ files: Rec.size(GRAPH_TREE), options: { depth: 1 } }]);
    expect(
      pipe(
        seen,
        Arr.flatMap(({ edges }) => edges),
      ),
    ).toStrictEqual(GRAPH_EDGES);
  }).pipe(services.runPromise));

test("fails when rules name a plugin that is not configured", () =>
  Effect.gen(function* unknown() {
    const failure = yield* Effect.flip(
      lintTree({ "libs/kit/package.json": "{}" }, { rules: { "gone/rule": "error" } }),
    );

    expect(failure.message).toContain("gone");
  }).pipe(services.runPromise));

test("finds nothing without rules or files", () =>
  Effect.gen(function* empty() {
    const withoutRules = yield* lintTree({ "libs/kit/kit.ts": MODULE });
    const withoutFiles = yield* lintTree({}, keeping(constVoid));

    expect([withoutRules, withoutFiles]).toStrictEqual([[], []]);
  }).pipe(services.runPromise));

/**
 * Bytes that are not valid UTF-8, to check such a file is reported.
 * @hime5 wism.test.lint.not-utf8-bytes
 */
const NOT_UTF8 = Buffer.from("fffe", "hex");

test("reports a file that is not UTF-8 instead of skipping it", () =>
  Effect.gen(function* notUtf8() {
    const quiet = defineRule({ meta: { description: "Reports nothing" }, check: constVoid });
    const diagnostics = yield* lintTree(
      { "ok.ts": MODULE, "bad.ts": NOT_UTF8 },
      {
        plugins: { local: definePlugin({ rules: { quiet } }) },
        rules: { "local/quiet": "error" },
      },
    );

    expect(
      pipe(
        diagnostics,
        Arr.map(({ path, rule, severity }) => `${severity} ${rule} ${path}`),
      ),
    ).toStrictEqual(["error utf8 bad.ts"]);
  }).pipe(services.runPromise));
