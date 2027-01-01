import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import {
  Array as Arr,
  Effect,
  Equal,
  Match,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { EDGES, UNREAD } from "./edges.test.fixture.ts";
import { definePlugin, defineRule, nativePlugin, wism } from "./index.ts";
import { WRITE_RULES_EXPECTED, WRITE_RULES_TREE } from "./lint.test.fixture.ts";
import type { Graph, GraphEdge, Rule } from "./rule/index.ts";

/** @hime5 wism.test.repository.tree */
type Tree = Readonly<Record<string, string | Uint8Array>>;

type Findings = Effect.Success<ReturnType<typeof lintFiles>>;

type ToolError = Effect.Error<ReturnType<typeof lintFiles>>;

type ToolServices = Effect.Services<ReturnType<typeof lintFiles>>;

type PlainCheck = NonNullable<Parameters<typeof defineRule>[0]>["check"];

type Settings = ReturnType<typeof wism>["settings"]["Type"];

/** @hime5 wism.test.repository.every-file */
const EVERY_FILE: readonly string[] = [];

const lintTree = (
  files: Tree,
  settings: Settings,
  selected: readonly string[] = EVERY_FILE,
): ReturnType<typeof lintFiles> => lintFiles(wism(), { files, settings, selected });

/** @hime5 wism.test.repository.read */
interface Read {
  readonly edges: readonly GraphEdge[];
  readonly findings: Findings;
}

const readTree = (tree: Tree): Effect.Effect<Read, ToolError, ToolServices> =>
  Effect.gen(function* read() {
    const seen: GraphEdge[] = [];
    const see = defineRule({
      meta: { description: "Keeps the edges" },
      check: ({ edges }) => {
        seen.push(...edges);
      },
    });
    const findings = yield* lintTree(tree, {
      plugins: { local: definePlugin({ rules: { see } }) },
      rules: { "local/see": "error" },
    });
    return { edges: seen, findings };
  });

const shownTarget = ({ target }: GraphEdge): string =>
  Match.value(target).pipe(
    Match.when({ type: "file" }, ({ value }) => value),
    Match.orElse(({ module, item }) => Arr.join([...module, ...item], "::")),
  );

const shownNames = ({ names }: GraphEdge): string =>
  pipe(
    names,
    Arr.map(({ name, as }) =>
      Option.match(Option.fromUndefinedOr(as), {
        onNone: () => ` [${name}]`,
        onSome: (exported) => ` [${name} as ${exported}]`,
      }),
    ),
    Arr.join(""),
  );

const shownEdges = (edges: readonly GraphEdge[]): readonly string[] =>
  pipe(
    edges,
    Arr.map(
      (edge) =>
        `${edge.from}:${String(edge.line)}:${String(edge.column)} ${shownTarget(edge)}${shownNames(edge)}`,
    ),
  );

/** @hime5 wism.test.lint.module-source */
const MODULE = "export const value = 1;\n";

/** @hime5 wism.test.lint.native-plugin */
const NATIVE = new URL("../test-plugin/Cargo.toml", import.meta.url).href;

/** @hime5 wism.test.lint.native-timeout */
const NATIVE_TIMEOUT = 600_000;

const idsOf = (findings: Findings): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ rule, file }) => `${rule} ${file}`),
  );

/** @hime5 wism.test.lint.graph-tree */
const GRAPH_TREE: Readonly<Record<string, string>> = {
  "libs/kit/package.json": `{ "name": "kit", "exports": "./src/app/index.ts" }`,
  "libs/kit/src/app/index.ts": `export * from "../entities/job/index.ts";\n`,
  "libs/kit/src/entities/job/index.ts": MODULE,
  "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
  "libs/core/src/features/sync.rs":
    "pub use crate::entities::note::{Note as Memo, *};\n#[cfg(test)]\nuse crate::features::text;\npub fn run() { stop() }\npub fn stop() {}\npub fn other() {}\n",
  "libs/core/src/entities/note.rs": "pub struct Note;\n",
};

/** @hime5 wism.test.lint.graph-target */
const NOTE = {
  type: "module",
  crate: "libs/core/src/lib.rs",
  from: ["features", "sync"],
  module: ["entities", "note"],
  file: "libs/core/src/entities/note.rs",
} as const;

/** @hime5 wism.test.lint.graph-edges */
const GRAPH_EDGES: readonly GraphEdge[] = [
  {
    from: "libs/core/src/features/sync.rs",
    specifier: "crate::entities::note::Note",
    target: { ...NOTE, item: ["Note"] },
    line: 1,
    column: 33,
    names: [{ name: "Note", as: "Memo" }],
    isTest: false,
  },
  {
    from: "libs/core/src/features/sync.rs",
    specifier: "crate::entities::note",
    target: { ...NOTE, item: [] },
    line: 1,
    column: 47,
    names: [{ name: "*", as: "*" }],
    isTest: false,
  },
  {
    from: "libs/core/src/features/sync.rs",
    specifier: "crate::features::text",
    target: {
      type: "module",
      crate: "libs/core/src/lib.rs",
      from: ["features", "sync"],
      module: ["features"],
      item: ["text"],
    },
    line: 3,
    column: 5,
    names: [{ name: "text" }],
    isTest: true,
  },
  {
    from: "libs/kit/package.json",
    specifier: "./src/app/index.ts",
    target: { type: "file", value: "libs/kit/src/app/index.ts" },
    line: 1,
    column: 29,
    names: [{ name: "*" }],
    isTest: false,
  },
  {
    from: "libs/kit/src/app/index.ts",
    specifier: "../entities/job/index.ts",
    target: { type: "file", value: "libs/kit/src/entities/job/index.ts" },
    line: 1,
    column: 15,
    names: [{ name: "*", as: "*" }],
    isTest: false,
  },
];

/** @hime5 wism.test.lint.graph-exports */
const GRAPH_EXPORTS: Graph["exports"] = {
  "libs/core/src/entities/note.rs": { Note: 0 },
  "libs/core/src/features/sync.rs": { run: 0, stop: 0, other: 1 },
  "libs/kit/src/entities/job/index.ts": { value: 0 },
};

/** @hime5 wism.test.lint.runs-plugins */
const runsPlugins = Effect.gen(function* plugins() {
  const noJob = defineRule({
    meta: { description: "Nothing imports the job entity" },
    check: ({ edges, report }) => {
      for (const edge of edges) {
        if (Str.includes("job")(edge.specifier)) {
          report({ file: edge.from, line: edge.line, message: "imports job" });
        }
      }
    },
  });
  const findings = yield* lintTree(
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
  deepStrictEqual(idsOf(findings), ["local/no-job libs/kit/src/app/index.ts"]);
});

/** @hime5 wism.test.lint.hands-context */
const handsContext = Effect.gen(function* graph() {
  const seen: (Graph & { readonly options: unknown })[] = [];
  const keep = defineRule({
    meta: { description: "Keeps the context" },
    options: Schema.Struct({ depth: Schema.Finite }),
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
      Arr.map(({ files, exports, options, settings }) => ({
        files: files.length,
        exports,
        options,
        settings,
      })),
    ),
    [
      {
        files: Rec.size(GRAPH_TREE),
        exports: GRAPH_EXPORTS,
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
  const fix = { start: MODULE.length, end: MODULE.length, text: "\n" };
  const spaced = defineRule({
    meta: { description: "Ends a module with a blank line" },
    check: ({ report }) => {
      report({ file: "libs/kit/kit.ts", message: "ends without a blank line", fix });
    },
  });
  const findings = yield* lintTree(
    { "libs/kit/package.json": `{ "name": "kit" }`, "libs/kit/kit.ts": MODULE },
    {
      plugins: { local: definePlugin({ rules: { spaced } }) },
      rules: { "local/spaced": "error" },
    },
  );
  deepStrictEqual(
    pipe(
      findings,
      Arr.map((finding) => finding.fix),
    ),
    [fix],
  );
});

/** @hime5 wism.test.lint.reports-all */
const reportsAll = Effect.gen(function* reportsAll() {
  const first = defineRule({
    meta: { description: "Reports after a pause" },
    check: Effect.fn(function* first({ report }: Parameters<PlainCheck>[0]) {
      yield* Effect.yieldNow;
      report({ file: "src/b.ts", line: 3, column: 4, message: "second file" });
      report({ file: "src/a.ts", message: "whole file" });
    }),
  });
  const second = defineRule({
    meta: { description: "Reports at once" },
    check: ({ report }) => {
      report({ file: "src/a.ts", line: 2, message: "whole line" });
    },
  });
  const findings = yield* lintTree(
    { "src/a.ts": MODULE, "src/b.ts": MODULE },
    {
      plugins: { local: definePlugin({ rules: { first, second } }) },
      rules: { "local/first": "error", "local/second": "error" },
    },
  );
  deepStrictEqual(findings, [
    { rule: "local/first", file: "src/a.ts", line: 1, column: 1, message: "whole file" },
    { rule: "local/second", file: "src/a.ts", line: 2, column: 1, message: "whole line" },
    { rule: "local/first", file: "src/b.ts", line: 3, column: 4, message: "second file" },
  ]);
});

/** @hime5 wism.test.lint.hands-no-settings */
const handsNoSettings = Effect.gen(function* handsNoSettings() {
  const seen: Graph["settings"][] = [];
  const see = defineRule({
    meta: { description: "Keeps the settings" },
    check: ({ settings }) => {
      seen.push(settings);
    },
  });
  yield* lintTree(
    { "src/a.ts": MODULE },
    {
      plugins: { local: definePlugin({ rules: { see } }) },
      rules: { "local/see": "error" },
    },
  );
  deepStrictEqual(seen, [{}]);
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
  const findings = yield* lintTree({ "libs/kit/kit.ts": MODULE }, {});
  deepStrictEqual(findings, []);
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
  const findings = yield* lintTree(
    { "ok.ts": MODULE, "bad.ts": NOT_UTF8 },
    {
      plugins: { local: definePlugin({ rules: { quiet } }) },
      rules: { "local/quiet": "error" },
    },
  );
  deepStrictEqual(idsOf(findings), ["utf8 bad.ts"]);
});

/** @hime5 wism.test.lint.checks-given-files */
const checksGivenFiles = Effect.gen(function* givenFiles() {
  const shared = defineRule({
    meta: { description: "Only one file imports a file" },
    check: ({ edges, report }) => {
      for (const { from, line, target } of edges) {
        const isShared = pipe(
          edges,
          Arr.some((other) => other.from !== from && Equal.equals(other.target, target)),
        );
        if (isShared) {
          report({ file: from, line, message: "imports a file that another file imports" });
        }
      }
    },
  });
  const findings = yield* lintTree(
    {
      "src/a.ts": 'import "./c.ts";\nimport "./d.ts";\n',
      "src/b.ts": 'import "./d.ts";\n',
      "src/c.ts": MODULE,
      "src/d.ts": MODULE,
    },
    {
      plugins: { local: definePlugin({ rules: { shared } }) },
      rules: { "local/shared": "error" },
    },
    ["src/a.ts"],
  );
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ file, line, message }) => ({ file, line, message })),
    ),
    [{ file: "src/a.ts", line: 2, message: "imports a file that another file imports" }],
  );
});

/** @hime5 wism.test.lint.waits-for-effect */
const waitsForEffect = Effect.gen(function* waitsForEffect() {
  const later = defineRule({
    meta: { description: "Reports after a pause" },
    check: Effect.fn(function* later({ files, report }: Parameters<PlainCheck>[0]) {
      yield* Effect.yieldNow;
      for (const file of files) {
        report({ file, message: "read after a pause" });
      }
    }),
  });
  const findings = yield* lintTree(
    { "src/a.ts": MODULE },
    {
      plugins: { local: definePlugin({ rules: { later } }) },
      rules: { "local/later": "error" },
    },
  );
  deepStrictEqual(idsOf(findings), ["local/later src/a.ts"]);
});

/** @hime5 wism.test.lint.broken-checks */
const BROKEN_CHECKS: readonly {
  readonly name: string;
  readonly check: PlainCheck;
  readonly reason: string;
}[] = [
  {
    name: "throws",
    check: (): void => {
      Option.getOrThrowWith(Option.none(), () => new TypeError("no edge"));
    },
    reason: "TypeError: no edge",
  },
  {
    name: "returns an Effect that dies",
    check: () => Effect.die(new TypeError("no edge")),
    reason: "TypeError: no edge",
  },
  {
    name: "refuses the graph",
    check: () => Effect.fail("no file matches"),
    reason: "no file matches",
  },
];

const namesBrokenRule = ({
  check,
  reason,
}: (typeof BROKEN_CHECKS)[number]): Effect.Effect<void, Findings, ToolServices> =>
  Effect.gen(function* broken() {
    const failure = yield* lintTree(
      { "src/a.ts": MODULE },
      {
        plugins: {
          local: definePlugin({
            rules: { broken: defineRule({ meta: { description: "Breaks" }, check }) },
          }),
        },
        rules: { "local/broken": "error" },
      },
    ).pipe(Effect.flip);
    deepStrictEqual(failure.message, `local/broken が失敗した: ${reason}`);
  });

const decodeGiven = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 wism.test.lint.runs-rust */
const runsRust = Effect.gen(function* rust() {
  const seen: unknown[] = [];
  const see = defineRule({
    meta: { description: "Keeps what it is given" },
    options: Schema.Struct({ depth: Schema.Finite }),
    check: ({ files, edges, exports, settings, options }) => {
      seen.push({ graph: { files, edges, exports, settings }, options });
    },
  });
  const findings = yield* lintTree(GRAPH_TREE, {
    plugins: { rs: nativePlugin(NATIVE), local: definePlugin({ rules: { see } }) },
    rules: { "rs/echo": ["error", { depth: 2 }], "local/see": ["error", { depth: 2 }] },
    settings: { local: { names: { first: 1 }, order: ["first"] } },
  });
  const message = pipe(
    findings,
    Arr.map((finding) => finding.message),
    Arr.join("\n"),
  );
  deepStrictEqual([yield* decodeGiven(message)], seen);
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

  it.effect("waits for the Effect that a rule returns", () => waitsForEffect);

  it.effect.each(BROKEN_CHECKS)("names a rule whose check $name", (broken) =>
    namesBrokenRule(broken),
  );

  it.effect(
    "hands a rule written in Rust what it hands a rule written in TypeScript",
    () => runsRust,
    {
      timeout: NATIVE_TIMEOUT,
    },
  );
});

layer(fixtureLayer)("wism without details", (it) => {
  it.effect(
    "reports what every rule reported, and starts at 1:1 without a position",
    () => reportsAll,
  );

  it.effect("hands empty settings when the config has none", () => handsNoSettings);
});

/** @hime5 wism.test.write-rules.is-test */
const isTest = Str.includes(".test.");

/** @hime5 wism.test.write-rules.support-folder */
const SUPPORT_FOLDER = "libs/kit/src/testing";

const graded = (settings: Settings): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  lintTree(WRITE_RULES_TREE, settings).pipe(
    Effect.map((findings) =>
      pipe(
        findings,
        Arr.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`),
      ),
    ),
  );

/** @hime5 wism.test.write-rules.folder-options */
const FolderOptions = Schema.Struct({ folders: Schema.Array(Schema.String) });

const reachedOf = (edge: GraphEdge): string =>
  Match.value(edge.target).pipe(
    Match.when({ type: "file" }, ({ value }) => value),
    Match.orElse(() => ""),
  );

const byTarget: Rule = defineRule({
  meta: { description: "Only tests import test support files" },
  options: FolderOptions,
  check: ({ edges, options: { folders }, report }) => {
    const inside = (file: string): boolean =>
      pipe(
        folders,
        Arr.some((folder) => Str.startsWith(`${folder}/`)(file)),
      );
    for (const edge of edges) {
      if (!isTest(edge.from) && !inside(edge.from) && inside(reachedOf(edge))) {
        report({
          file: edge.from,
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
  options: FolderOptions,
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (!isTest(edge.from) && Str.includes("/testing/")(edge.specifier)) {
        report({
          file: edge.from,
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

      deepStrictEqual(found, ["local/no-test-support libs/kit/src/job/index.ts:2"]);
    }),
  );

  it.effect("a rule that is only registered never runs", () =>
    Effect.gen(function* registered() {
      const found = yield* graded(registeredOnly());

      deepStrictEqual(found, []);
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
