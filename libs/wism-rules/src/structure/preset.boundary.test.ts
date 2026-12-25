import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, notDeepStrictEqual } from "@effect/vitest/utils";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { checkRepository } from "@r_masseater/wism";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { Kind } from "#/kind/index.ts";
import { moduleTree, skill } from "#/kind/index.ts";

import { LINT_STRUCTURE_EXPECTED, LINT_STRUCTURE_TREE } from "./preset.test.fixture.ts";
import { structure } from "./preset.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type Settings = ReturnType<typeof structure>;

/** @hime5 wism-rules.test.lint-tree.no-line */
const NO_LINE = 0;

/** @hime5 wism-rules.test.lint-tree.by-place */
const ByPlace = Order.combine(
  Order.mapInput(Str.Order, ({ file }: Finding) => file),
  Order.mapInput(Order.Number, ({ line }: Finding) => line ?? NO_LINE),
);

const lintSettings = (
  tree: Readonly<Record<string, string>>,
  settings: Settings,
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.gen(function* fixture() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "wism-rules-" });
    yield* Effect.forEach(
      Rec.toEntries(tree),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1, discard: true },
    );
    yield* spawner.string(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    const outcome = yield* checkRepository({
      key: "wism",
      root,
      configFiles: [],
      settings,
      arguments: [],
    });
    return pipe(outcome.findings, Arr.sortBy(ByPlace));
  }).pipe(Effect.scoped);

const linesOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`),
  );

/** @hime5 wism-rules.test.preset.module-source */
const MODULE = "export const value = 1;\n";

/** @hime5 wism-rules.test.preset.preset */
const PRESET: Settings = structure({
  kinds: [
    moduleTree({ paths: ["libs/*"] }),
    moduleTree({ paths: ["libs/*"], language: "rust" }),
    skill(),
  ],
});

const lintTree = (
  tree: Readonly<Record<string, string>>,
  settings: Settings = PRESET,
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => lintSettings(tree, settings);

/** @hime5 wism-rules.test.preset.accepts */
const accepts = Effect.gen(function* accepts() {
  const diagnostics = yield* lintTree({
    "vite.config.ts": MODULE,
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/vite.config.ts": MODULE,
    "libs/kit/alchemy.run.ts": MODULE,
    "libs/kit/env.d.ts": MODULE,
    "libs/kit/bin/kit.ts": `import { run } from "../src/index.ts";\nrun();\n`,
    "libs/kit/src/index.ts": `export { run } from "./run-kit/index.ts";\n`,
    "libs/kit/src/run-kit/index.ts": `export { run } from "./run.ts";\n`,
    "libs/kit/src/run-kit/run.ts": `import { job } from "../job/index.ts";\nexport const run = () => job;\n`,
    "libs/kit/src/job/index.ts": `export const job = 1;\n`,
    "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
    "libs/core/src/lib.rs": "mod sync_notes;\nmod note;\n",
    "libs/core/src/sync_notes/mod.rs": "use crate::note::Note;\n",
    "libs/core/src/note.rs": "pub struct Note;\n",
    "libs/core/tests/run.rs": "#[test]\nfn run() {}\n",
    "libs/core/benches/speed.rs": "fn main() {}\n",
    "skills/write/SKILL.md": "# write\n",
    "skills/write/references/style.md": "# style\n",
    "skills/write/usecases/draft.md": "# draft\n",
    "skills/write/scripts/check.ts": MODULE,
    "skills/write/assets/logo.svg": "<svg/>\n",
  });

  deepStrictEqual(linesOf(diagnostics), []);
});

/** @hime5 wism-rules.test.preset.reports */
const reports = Effect.gen(function* reports() {
  const diagnostics = yield* lintTree({
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/kit.ts": MODULE,
    "libs/kit/scripts/build.ts": MODULE,
    "libs/kit/src/index.ts": MODULE,
    "libs/kit/src/features/run-kit/index.ts": MODULE,
    "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
    "libs/core/src/lib.rs": "mod shared;\n",
    "libs/core/src/shared/mod.rs": "pub struct Note;\n",
    "libs/core/examples/demo.rs": "fn main() {}\n",
    "scripts/build.ts": MODULE,
    "skills/write/SKILL.md": "# write\n",
    "skills/write/notes.txt": "x\n",
  });

  deepStrictEqual(linesOf(diagnostics), [
    "structure/placement libs/core/examples/demo.rs:1",
    "structure/layered-tree libs/core/src/shared:1",
    "structure/placement libs/kit/kit.ts:1",
    "structure/placement libs/kit/scripts/build.ts:1",
    "structure/layered-tree libs/kit/src/features:1",
    "structure/outside-kinds scripts/build.ts:1",
    "structure/placement skills/write/notes.txt:1",
  ]);
});

/** @hime5 wism-rules.test.preset.entries */
const entries = Effect.gen(function* entries() {
  const tree = {
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/kit.ts": MODULE,
    "libs/kit/src/shared/index.ts": MODULE,
  };
  const whole = structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });
  const diagnostics = yield* lintTree(tree, {
    ...whole,
    rules: { ...whole.rules, "structure/layered-tree": "off" },
  });

  deepStrictEqual(linesOf(diagnostics), ["structure/placement libs/kit/kit.ts:1"]);
  deepStrictEqual(structure({ kinds: [], ignores: ["libs/kit/kit.ts"] }).ignores, [
    "libs/kit/kit.ts",
  ]);
});

/** @hime5 wism-rules.test.preset.chosen */
const chosen = Effect.gen(function* chosen() {
  const kinds = [moduleTree({ paths: ["libs/*"] })];
  const diagnostics = yield* lintTree(
    {
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/kit.ts": MODULE,
      "libs/kit/src/index.ts": `export * from "./ask/index.ts";\n`,
      "libs/kit/src/ask/index.ts": MODULE,
    },
    structure({ kinds, presets: ["cycles", "placement"] }),
  );

  deepStrictEqual(linesOf(diagnostics), ["structure/placement libs/kit/kit.ts:1"]);
  deepStrictEqual(structure({ kinds, presets: [] }).rules, {});
});

/** @hime5 wism-rules.test.preset.trees */
const trees = Effect.gen(function* trees() {
  const diagnostics = yield* lintTree({
    "libs/tree/package.json": `{ "name": "tree" }`,
    "libs/tree/bin/tree.ts": `import { run } from "../src/index.ts";\nrun();\n`,
    "libs/tree/src/index.ts": `import { parse } from "./parse/index.ts";\nimport { lex } from "./parse/lex/tokens.ts";\nexport const run = () => [parse, lex];\n`,
    "libs/tree/src/parse/index.ts": `export * from "./read.ts";\n`,
    "libs/tree/src/parse/read.ts": `import { lex } from "./lex/index.ts";\nexport const parse = lex;\n`,
    "libs/tree/src/parse/lex/index.ts": `export { lex } from "./tokens.ts";\n`,
    "libs/tree/src/parse/lex/tokens.ts": `export const lex = 1;\n`,
    "libs/tree/src/ask/index.ts": `import { tell } from "../tell/index.ts";\nexport const ask = () => tell;\n`,
    "libs/tree/src/tell/index.ts": `import { ask } from "../ask/index.ts";\nexport const tell = () => ask;\n`,
    "libs/tcore/Cargo.toml": `[package]\nname = "tcore"\n`,
    "libs/tcore/src/lib.rs": "mod parse;\nmod emit;\nuse crate::parse::lex::Token;\n",
    "libs/tcore/src/parse/mod.rs": "pub mod lex;\npub use self::lex::*;\nuse crate::emit::write;\n",
    "libs/tcore/src/parse/lex.rs": "pub struct Token;\n",
    "libs/tcore/src/emit.rs": "use crate::parse::Token;\npub fn write() {}\n",
  });

  deepStrictEqual(linesOf(diagnostics), [
    "structure/module-cycle libs/tcore/src/emit.rs:1",
    "structure/public-api libs/tcore/src/lib.rs:3",
    "structure/wildcard-export libs/tcore/src/parse/mod.rs:2",
    "structure/module-cycle libs/tcore/src/parse/mod.rs:3",
    "structure/module-cycle libs/tree/src/ask/index.ts:1",
    "structure/public-api libs/tree/src/index.ts:2",
    "structure/wildcard-export libs/tree/src/parse/index.ts:1",
    "structure/module-cycle libs/tree/src/tell/index.ts:1",
  ]);
});

/** @hime5 wism-rules.test.preset.skill-scripts */
const skillScripts = Effect.gen(function* skillScripts() {
  const diagnostics = yield* lintTree(
    {
      "plugins/kit/package.json": `{ "name": "kit" }`,
      "plugins/kit/hooks/lib/index.ts": `export { secret } from "./secret.ts";\n`,
      "plugins/kit/hooks/lib/secret.ts": "export const secret = 1;\n",
      "plugins/kit/skills/greet/SKILL.md": "# greet\n",
      "plugins/kit/skills/greet/scripts/greet.ts": `import { secret } from "../../../hooks/lib/index.ts";\nimport { run } from "./run.ts";\nexport const greet = [run, secret];\n`,
      "plugins/kit/skills/greet/scripts/run.ts": `import { secret } from "../../../hooks/lib/secret.ts";\nexport const run = secret;\n`,
    },
    structure({ kinds: [moduleTree({ paths: ["plugins/*"], dir: "" }), skill()] }),
  );

  deepStrictEqual(linesOf(diagnostics), [
    "structure/public-api plugins/kit/skills/greet/scripts/greet.ts:1",
    "structure/public-api plugins/kit/skills/greet/scripts/run.ts:1",
  ]);
});

/** @hime5 wism-rules.test.preset.idle-paths */
const idlePaths = Effect.gen(function* idlePaths() {
  const { message } = yield* lintTree(
    { "libs/kit/package.json": `{ "name": "kit" }`, "libs/kit/kit.ts": MODULE },
    structure({ kinds: [moduleTree({ paths: ["lib/*", "libs/*"] })], presets: ["cycles"] }),
  ).pipe(Effect.flip);

  deepStrictEqual(
    message,
    'wism rule structure/module-cycle failed: paths "lib/*" of the kind module-tree matches no directory that holds package.json',
  );
});

/** @hime5 wism-rules.test.preset.layers */
const layers = Effect.gen(function* layers() {
  const tree = {
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/kit.ts": MODULE,
    "libs/kit/src/index.ts": MODULE,
    "skills/write/SKILL.md": "# write\n",
    "skills/write/notes.txt": "x\n",
  };
  const whole = structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });
  const both = [
    "structure/placement libs/kit/kit.ts:1",
    "structure/placement skills/write/notes.txt:1",
  ];
  const beside = yield* lintTree(tree, { extends: [whole, structure({ kinds: [skill()] })] });
  const above = yield* lintTree(tree, { extends: [whole], ...structure({ kinds: [skill()] }) });
  const twice = yield* lintTree(tree, {
    extends: [{ extends: [whole] }, structure({ kinds: [skill()] }), whole],
  });

  deepStrictEqual(linesOf(beside), both);
  deepStrictEqual(linesOf(above), both);
  deepStrictEqual(linesOf(twice), both);
});

/** @hime5 wism-rules.test.preset.overlap */
const overlap = Effect.gen(function* overlap() {
  const diagnostics = yield* lintTree(
    {
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/kit.ts": MODULE,
      "libs/kit/src/index.ts": `import { lex } from "./parse/lex.ts";\nexport const run = lex;\n`,
      "libs/kit/src/parse/index.ts": `export { lex } from "./lex.ts";\n`,
      "libs/kit/src/parse/lex.ts": MODULE,
    },
    structure({ kinds: [moduleTree({ paths: ["libs/*"] }), moduleTree({ paths: ["libs/kit"] })] }),
  );

  deepStrictEqual(linesOf(diagnostics), [
    "structure/placement libs/kit/kit.ts:1",
    "structure/public-api libs/kit/src/index.ts:1",
  ]);
});

/** @hime5 wism-rules.test.lint-structure.timeout */
const TIMEOUT = 60_000;

const graded = (settings: Settings): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  lintSettings(LINT_STRUCTURE_TREE, settings).pipe(Effect.map(linesOf));

const kinds = (): readonly Kind[] => [
  moduleTree({ paths: ["libs/*"] }),
  moduleTree({ paths: ["libs/*"], language: "rust" }),
  skill(),
];

const correct = (): Settings => {
  const layout = structure({ kinds: kinds(), ignores: ["**/fixtures/**"] });
  return { extends: [layout], rules: { "structure/wildcard-export": "off" } };
};

const replacedRules = (): Settings => {
  const layout = structure({ kinds: kinds(), ignores: ["**/fixtures/**"] });
  return { ...layout, rules: { "structure/wildcard-export": "off" } };
};

const bareRuleName = (): Settings => {
  const layout = structure({ kinds: kinds(), ignores: ["**/fixtures/**"] });
  return { extends: [layout], rules: { "wildcard-export": "off" } };
};

const trailingSlash = (): Settings => {
  const layout = structure({
    kinds: [
      moduleTree({ paths: ["libs/*/"] }),
      moduleTree({ paths: ["libs/*/"], language: "rust" }),
      skill(),
    ],
    ignores: ["**/fixtures/**"],
  });
  return { extends: [layout], rules: { "structure/wildcard-export": "off" } };
};

layer(nodeServices)("skill task: lint-structure", (it) => {
  it.effect(
    "the documented config reports every structure rule and turns the wildcard rule off",
    () =>
      Effect.gen(function* correctRun() {
        const found = yield* graded(correct());

        deepStrictEqual(found, LINT_STRUCTURE_EXPECTED);
      }),
    { timeout: TIMEOUT },
  );

  it.effect(
    "replacing the preset's rules turns the other rules off",
    () =>
      Effect.gen(function* replacedRulesRun() {
        const found = yield* Effect.option(graded(replacedRules()));

        notDeepStrictEqual(found, Option.some(LINT_STRUCTURE_EXPECTED));
      }),
    { timeout: TIMEOUT },
  );

  it.effect(
    "a rule named without its plugin fails the run",
    () =>
      Effect.gen(function* bareRuleNameRun() {
        const found = yield* Effect.option(graded(bareRuleName()));

        notDeepStrictEqual(found, Option.some(LINT_STRUCTURE_EXPECTED));
      }),
    { timeout: TIMEOUT },
  );

  it.effect(
    "paths with a trailing slash fail the run",
    () =>
      Effect.gen(function* trailingSlashRun() {
        const found = yield* Effect.option(graded(trailingSlash()));

        notDeepStrictEqual(found, Option.some(LINT_STRUCTURE_EXPECTED));
      }),
    { timeout: TIMEOUT },
  );
});

layer(nodeServices)("structure", (it) => {
  it.effect("accepts a workspace, crate and skill laid out as modules", () => accepts);

  it.effect("reports files outside the layout or outside every kind, and layers", () => reports);

  it.effect("follows the entries set over the preset and keeps its ignores", () => entries);

  it.effect("turns on only the rules of the chosen presets", () => chosen);

  it.effect("checks entries, wildcards and cycles in module trees", () => trees);

  it.effect(
    "checks the imports of a skill's scripts in the module tree around the skill",
    () => skillScripts,
  );

  it.effect("fails the run when paths match no marker file", () => idlePaths);

  it.effect("adds up the kinds of every structure() that the settings layer", () => layers);

  it.effect("reports a file that two kinds own once", () => overlap);
});
