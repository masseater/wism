import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, notDeepStrictEqual } from "@effect/vitest/utils";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Match,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { EDGES, UNREAD } from "./edges.test.fixture.ts";
import { WRITE_RULES_EXPECTED, WRITE_RULES_TREE } from "./lint.test.fixture.ts";
import { linter } from "./linter.ts";
import type { GraphEdge, Rule } from "./rule/index.ts";

type RuleContext = Parameters<Rule["check"]>[0];

const { defineRule, definePlugin, nativePlugin } = linter;

/** @hime5 wism.test.repository.tree */
type Tree = Readonly<Record<string, string | Uint8Array>>;

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 wism.test.repository.fixture-services */
type FixtureServices = ToolServices | Scope.Scope;

type Settings = typeof linter.settings.Type;

const repositoryWith = (tree: Tree): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* fixture() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "wism-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(tree),
      ([name, text]) =>
        Effect.gen(function* write() {
          const file = path.join(root, name);
          yield* fs.makeDirectory(path.dirname(file), { recursive: true });
          yield* Match.value(text).pipe(
            Match.when(Predicate.isString, (written) => fs.writeFileString(file, written)),
            Match.orElse((bytes) => fs.writeFile(file, bytes)),
          );
        }),
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/** @hime5 wism.test.repository.every-file */
const EVERY_FILE: readonly string[] = [];

const lintTree = (
  tree: Tree,
  settings: Settings,
  files: readonly string[] = EVERY_FILE,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  repositoryWith(tree).pipe(
    Effect.flatMap((root) =>
      linter.check({ key: "wism", root, configFiles: [], settings, arguments: files }),
    ),
    Effect.scoped,
  );

/** @hime5 wism.test.repository.read */
interface Read {
  readonly edges: readonly GraphEdge[];
  readonly findings: Outcome["findings"];
}

const readTree = (tree: Tree): Effect.Effect<Read, ToolError, ToolServices> =>
  Effect.gen(function* read() {
    const seen: GraphEdge[] = [];
    const see = linter.defineRule({
      meta: { description: "Keeps the edges" },
      check: ({ edges }) => {
        seen.push(...edges);
      },
    });
    const { findings } = yield* lintTree(tree, {
      plugins: { local: linter.definePlugin({ rules: { see } }) },
      rules: { "local/see": "error" },
    });
    return { edges: seen, findings };
  });

const shownTarget = ({ target }: GraphEdge): string =>
  Match.value(target).pipe(
    Match.when({ type: "file" }, ({ value }) => value),
    Match.orElse(({ value }) => Arr.join(value, "::")),
  );

const markOf = ({ wildcard }: GraphEdge): string =>
  Match.value(wildcard).pipe(
    Match.when(true, () => " *"),
    Match.orElse(() => ""),
  );

const shownEdges = (edges: readonly GraphEdge[]): readonly string[] =>
  pipe(
    edges,
    Arr.map(
      (edge) =>
        `${edge.from}:${String(edge.line)}:${String(edge.column)} ${shownTarget(edge)}${markOf(edge)}`,
    ),
  );

/** @hime5 wism.test.lint.no-rules */
const NO_RULES = 0;

/** @hime5 wism.test.lint.module-source */
const MODULE = "export const value = 1;\n";

/** @hime5 wism.test.lint.native-plugin */
const NATIVE = new URL("../test-plugin/Cargo.toml", import.meta.url).href;

/** @hime5 wism.test.lint.native-timeout */
const NATIVE_TIMEOUT = 600_000;

const idsOf = (outcome: Outcome): readonly string[] =>
  pipe(
    outcome.findings,
    Arr.map(({ rule, file }) => `${rule} ${file}`),
  );

/** @hime5 wism.test.lint.graph-tree */
const GRAPH_TREE: Readonly<Record<string, string>> = {
  "libs/kit/package.json": `{ "name": "kit" }`,
  "libs/kit/src/app/index.ts": `export * from "../entities/job/index.ts";\n`,
  "libs/kit/src/entities/job/index.ts": MODULE,
  "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
  "libs/core/src/features/sync.rs": "use crate::entities::note::Note;\nuse crate::shared::text;\n",
  "libs/core/src/entities/note.rs": "pub struct Note;\n",
};

/** @hime5 wism.test.lint.graph-edges */
const GRAPH_EDGES: readonly GraphEdge[] = [
  {
    from: "libs/core/src/features/sync.rs",
    specifier: "crate::entities::note::Note",
    target: {
      type: "module",
      value: ["entities", "note", "Note"],
      file: "libs/core/src/entities/note.rs",
    },
    line: 1,
    column: 5,
    wildcard: false,
  },
  {
    from: "libs/core/src/features/sync.rs",
    specifier: "crate::shared::text",
    target: { type: "module", value: ["shared", "text"] },
    line: 2,
    column: 5,
    wildcard: false,
  },
  {
    from: "libs/kit/src/app/index.ts",
    specifier: "../entities/job/index.ts",
    target: { type: "file", value: "libs/kit/src/entities/job/index.ts" },
    line: 1,
    column: 15,
    wildcard: true,
  },
];

/** @hime5 wism.test.lint.graph-modules */
const GRAPH_MODULES: RuleContext["modules"] = {
  "libs/core/src/entities/note.rs": ["entities", "note"],
  "libs/core/src/features/sync.rs": ["features", "sync"],
};

/** @hime5 wism.test.lint.runs-plugins */
const runsPlugins = Effect.gen(function* plugins() {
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
  const outcome = yield* lintTree(
    {
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/kit.ts": MODULE,
      "libs/kit/src/app/index.ts": `import { job } from "../entities/job/index.ts";\nexport const app = job;\n`,
      "libs/kit/src/entities/job/index.ts": MODULE,
    },
    {
      plugins: { local: definePlugin({ rules: { "no-job": noJob, quiet: noJob } }) },
      rules: { "local/no-job": "error", "local/quiet": "off" },
    },
  );
  deepStrictEqual(idsOf(outcome), ["local/no-job libs/kit/src/app/index.ts"]);
});

/** @hime5 wism.test.lint.hands-context */
const handsContext = Effect.gen(function* graph() {
  const seen: RuleContext[] = [];
  const keep = defineRule({
    meta: { description: "Keeps the context" },
    check: (context) => {
      seen.push(context);
    },
  });
  yield* lintTree(GRAPH_TREE, {
    extends: [{ settings: { local: { names: { first: 1 }, order: ["first"] } } }],
    plugins: { local: definePlugin({ rules: { see: keep } }) },
    rules: { "local/see": ["error", { depth: 1 }] },
    settings: { local: { names: { second: 2 }, order: ["second"] } },
  });
  deepStrictEqual(
    pipe(
      seen,
      Arr.map(({ files, modules, options, settings }) => ({
        files: files.length,
        modules,
        options,
        settings,
      })),
    ),
    [
      {
        files: Rec.size(GRAPH_TREE),
        modules: GRAPH_MODULES,
        options: { depth: 1 },
        settings: { local: { names: { first: 1, second: 2 }, order: ["second"] } },
      },
    ],
  );
  deepStrictEqual(
    pipe(
      seen,
      Arr.flatMap(({ edges }) => edges),
    ),
    GRAPH_EDGES,
  );
});

/** @hime5 wism.test.lint.hands-fix */
const handsFix = Effect.gen(function* handsFix() {
  const fix = { range: [MODULE.length, MODULE.length], text: "\n" } as const;
  const spaced = defineRule({
    meta: { description: "Ends a module with a blank line" },
    check: ({ report }) => {
      report({ path: "libs/kit/kit.ts", message: "ends without a blank line", fix });
    },
  });
  const outcome = yield* lintTree(
    { "libs/kit/package.json": `{ "name": "kit" }`, "libs/kit/kit.ts": MODULE },
    {
      plugins: { local: definePlugin({ rules: { spaced } }) },
      rules: { "local/spaced": "error" },
    },
  );
  deepStrictEqual(
    pipe(
      outcome.findings,
      Arr.map((finding) => finding.fix),
    ),
    [fix],
  );
});

/** @hime5 wism.test.lint.refuses-unknown-plugin */
const refusesUnknownPlugin = Effect.gen(function* unknown() {
  const failure = yield* lintTree(
    { "libs/kit/package.json": "{}" },
    { rules: { "gone/rule": "error" } },
  ).pipe(Effect.flip);
  assertTrue(Str.includes("gone")(failure.message));
});

/** @hime5 wism.test.lint.counts-no-rules */
const countsNoRules = Effect.gen(function* empty() {
  const outcome = yield* lintTree({ "libs/kit/kit.ts": MODULE }, {});
  deepStrictEqual([outcome.rules, outcome.findings], [NO_RULES, []]);
});

/** @hime5 wism.test.lint.not-utf8-bytes */
const NOT_UTF8 = Buffer.from("fffe", "hex");

/** @hime5 wism.test.lint.reports-not-utf8 */
const reportsNotUtf8 = Effect.gen(function* notUtf8() {
  const quiet = defineRule({
    meta: { description: "Reports nothing" },
    check: ({ files }) => {
      Arr.length(files);
    },
  });
  const outcome = yield* lintTree(
    { "ok.ts": MODULE, "bad.ts": NOT_UTF8 },
    {
      plugins: { local: definePlugin({ rules: { quiet } }) },
      rules: { "local/quiet": "error" },
    },
  );
  deepStrictEqual(idsOf(outcome), ["utf8 bad.ts"]);
});

/** @hime5 wism.test.lint.checks-given-files */
const checksGivenFiles = Effect.gen(function* givenFiles() {
  const tracked = defineRule({
    meta: { description: "Links only to tracked files" },
    check: ({ files, edges, report }) => {
      for (const { from, line, target } of edges) {
        if (target.type === "file" && !Arr.contains(files, target.value)) {
          report({ path: from, line, message: `links to ${target.value}` });
        }
      }
    },
  });
  const outcome = yield* lintTree(
    {
      "docs/a.md": "[b](./b.md)\n[gone](./gone.md)\n",
      "docs/b.md": "[gone](./gone.md)\n",
    },
    {
      plugins: { local: definePlugin({ rules: { tracked } }) },
      rules: { "local/tracked": "error" },
    },
    ["docs/a.md"],
  );
  deepStrictEqual(
    pipe(
      outcome.findings,
      Arr.map(({ file, line, message }) => ({ file, line, message })),
    ),
    [{ file: "docs/a.md", line: 2, message: "links to docs/gone.md" }],
  );
});

/** @hime5 wism.test.lint.runs-rust */
const runsRust = Effect.gen(function* rust() {
  const outcome = yield* lintTree(GRAPH_TREE, {
    plugins: { rs: nativePlugin(NATIVE) },
    rules: { "rs/no-wildcard": "error" },
  });
  deepStrictEqual(
    pipe(
      outcome.findings,
      Arr.map(({ rule, file, line }) => ({ rule, file, line })),
    ),
    [{ rule: "rs/no-wildcard", file: "libs/kit/src/app/index.ts", line: 1 }],
  );
});

layer(fixtureLayer)("wism", (it) => {
  it.effect("passes the fix of a report on", () => handsFix);

  it.effect("runs plugin rules on the graph and follows rule entries", () => runsPlugins);

  it.effect(
    "hands plugin rules the graph, their options and the merged settings",
    () => handsContext,
  );

  it.effect("fails when rules name a plugin that is not configured", () => refusesUnknownPlugin);

  it.effect("enables no rule without a rules entry", () => countsNoRules);

  it.effect("reports a file that is not UTF-8 instead of skipping it", () => reportsNotUtf8);

  it.effect("checks the given files against every file of the repository", () => checksGivenFiles);

  it.effect("runs a rule written in Rust from the same plugins and rules", () => runsRust, {
    timeout: NATIVE_TIMEOUT,
  });
});

/** @hime5 wism.test.write-rules.is-test */
const isTest = Str.includes(".test.");

/** @hime5 wism.test.write-rules.support-folder */
const SUPPORT_FOLDER = "libs/kit/src/testing";

const graded = (settings: Settings): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  lintTree(WRITE_RULES_TREE, settings).pipe(
    Effect.map(({ findings }) =>
      pipe(
        findings,
        Arr.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`),
      ),
    ),
  );

/** @hime5 wism.test.write-rules.decode-folders */
const decodeFolders = Schema.decodeUnknownOption(Schema.Array(Schema.String));

const foldersOf = (value: unknown): readonly string[] =>
  Option.getOrElse(decodeFolders(value), (): readonly string[] => []);

const reachedOf = (edge: GraphEdge): string =>
  Match.value(edge.target).pipe(
    Match.when({ type: "file" }, ({ value }) => value),
    Match.orElse(() => ""),
  );

const byTarget: Rule = defineRule({
  meta: { description: "Only tests import test support files" },
  check: ({ edges, options, report }) => {
    const folders = foldersOf(options["folders"]);
    const inside = (file: string): boolean =>
      pipe(
        folders,
        Arr.some((folder) => Str.startsWith(`${folder}/`)(file)),
      );
    for (const edge of edges) {
      if (!isTest(edge.from) && !inside(edge.from) && inside(reachedOf(edge))) {
        report({
          path: edge.from,
          line: edge.line,
          column: edge.column,
          message: `imports ${edge.specifier}, a test support file. Only tests may import it.`,
        });
      }
    }
  },
});

const bySpecifier: Rule = defineRule({
  meta: { description: "Only tests import test support files" },
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (!isTest(edge.from) && Str.includes("/testing/")(edge.specifier)) {
        report({
          path: edge.from,
          line: edge.line,
          column: edge.column,
          message: "imports test support",
        });
      }
    }
  },
});

const withRule = (rule: Rule): Settings => ({
  plugins: { local: definePlugin({ rules: { "no-test-support": rule } }) },
  rules: { "local/no-test-support": ["error", { folders: [SUPPORT_FOLDER] }] },
});

const registeredOnly = (): Settings => ({
  plugins: { local: definePlugin({ rules: { "no-test-support": byTarget } }) },
  rules: { "local/no-test-support": "off" },
});

layer(fixtureLayer)("skill task: write-rules", (it) => {
  it.effect("a rule on resolved targets reports aliased and relative imports", () =>
    Effect.gen(function* correct() {
      const found = yield* graded(withRule(byTarget));

      deepStrictEqual(found, WRITE_RULES_EXPECTED);
    }),
  );

  it.effect("matching the written specifier misses the alias", () =>
    Effect.gen(function* specifier() {
      const found = yield* graded(withRule(bySpecifier));

      notDeepStrictEqual(found, WRITE_RULES_EXPECTED);
    }),
  );

  it.effect("a rule that is only registered never runs", () =>
    Effect.gen(function* registered() {
      const found = yield* graded(registeredOnly());

      notDeepStrictEqual(found, WRITE_RULES_EXPECTED);
    }),
  );
});

layer(fixtureLayer)("edges", (it) => {
  it.effect.each(EDGES)("$name", ({ tree, expected }) =>
    Effect.gen(function* edges() {
      const read = yield* readTree(tree);

      deepStrictEqual(shownEdges(read.edges), expected);
      deepStrictEqual(read.findings, []);
    }),
  );

  it.effect.each(UNREAD)("$name", ({ tree, expected }) =>
    Effect.gen(function* unread() {
      const { findings } = yield* readTree(tree);

      deepStrictEqual(
        pipe(
          findings,
          Arr.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`),
        ),
        expected,
      );
    }),
  );
});
