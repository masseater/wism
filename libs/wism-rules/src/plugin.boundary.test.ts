import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { wism } from "@r_masseater/wism";
import { Array as Arr, Effect, pipe } from "effect";

import { moduleTree, skill, structure } from "./index.ts";
import {
  AT_START,
  LINT_STRUCTURE_EXPECTED,
  LINT_STRUCTURE_TREE,
  MODULE_SOURCE,
  MODULE_TREES,
  MODULE_TREES_EXPECTED,
  REPEATED_IMPORTS,
  REPEATED_IMPORTS_EXPECTED,
  SAYS,
} from "./rules.test.fixture.ts";
import type { Found } from "./rules.test.fixture.ts";

type Kind = ReturnType<typeof moduleTree>;

type ToolError = Effect.Error<ReturnType<typeof lintFiles>>;

type ToolServices = Effect.Services<ReturnType<typeof lintFiles>>;

type Settings = ReturnType<typeof structure>;

const lintSettings = (
  files: Readonly<Record<string, string>>,
  settings: Settings,
  selected: readonly string[] = [],
): Effect.Effect<readonly Found[], ToolError, ToolServices> =>
  lintFiles(wism(), { files, settings, selected }).pipe(
    Effect.map((findings) =>
      pipe(
        findings,
        Arr.map(({ rule, file, line = AT_START.line, column = AT_START.column, message }) => ({
          rule,
          file,
          line,
          column,
          message,
        })),
      ),
    ),
  );

/** @hime5 wism-rules.test.plugin.structure */
const STRUCTURE: Settings = structure({
  kinds: [
    moduleTree({ paths: ["libs/*"] }),
    moduleTree({ paths: ["libs/*"], language: "rust" }),
    skill(),
  ],
});

const lintTree = (
  tree: Readonly<Record<string, string>>,
  settings: Settings = STRUCTURE,
): Effect.Effect<readonly Found[], ToolError, ToolServices> => lintSettings(tree, settings);

/** @hime5 wism-rules.test.plugin.accepts */
const accepts = Effect.gen(function* accepts() {
  const diagnostics = yield* lintTree({
    "vite.config.ts": MODULE_SOURCE,
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/vite.config.ts": MODULE_SOURCE,
    "libs/kit/alchemy.run.ts": MODULE_SOURCE,
    "libs/kit/env.d.ts": MODULE_SOURCE,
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
    "skills/write/scripts/check.ts": MODULE_SOURCE,
    "skills/write/assets/logo.svg": "<svg/>\n",
    "skills/write/evals/short-note/prompt.md": "# short note\n",
    "skills/write/evals/short-note/graders/tone.md": "# tone\n",
  });

  deepStrictEqual(diagnostics, []);
});

/** @hime5 wism-rules.test.plugin.misplaced */
const MISPLACED: Readonly<Record<string, string>> = {
  "libs/kit/package.json": `{ "name": "kit" }`,
  "libs/kit/kit.ts": MODULE_SOURCE,
  "libs/kit/scripts/build.ts": MODULE_SOURCE,
  "libs/kit/src/index.ts": MODULE_SOURCE,
  "libs/kit/src/features/run-kit/index.ts": MODULE_SOURCE,
  "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
  "libs/core/src/lib.rs": "mod shared;\n",
  "libs/core/src/shared/mod.rs": "pub struct Note;\n",
  "libs/core/examples/demo.rs": "fn main() {}\n",
  "scripts/build.ts": MODULE_SOURCE,
  "skills/write/SKILL.md": "# write\n",
  "skills/write/notes.txt": "x\n",
};

/** @hime5 wism-rules.test.plugin.reports */
const reports = Effect.gen(function* reports() {
  const diagnostics = yield* lintTree(MISPLACED);

  deepStrictEqual(diagnostics, [
    {
      ...AT_START,
      rule: "structure/placement",
      file: "libs/core/examples/demo.rs",
      message: SAYS.rust,
    },
    {
      ...AT_START,
      rule: "structure/layered-tree",
      file: "libs/core/src/shared/mod.rs",
      message: `sits in libs/core/src/shared, ${SAYS.noLayers}`,
    },
    { ...AT_START, rule: "structure/placement", file: "libs/kit/kit.ts", message: SAYS.script },
    {
      ...AT_START,
      rule: "structure/placement",
      file: "libs/kit/scripts/build.ts",
      message: SAYS.script,
    },
    {
      ...AT_START,
      rule: "structure/layered-tree",
      file: "libs/kit/src/features/run-kit/index.ts",
      message: `sits in libs/kit/src/features, ${SAYS.noLayers}`,
    },
    {
      ...AT_START,
      rule: "structure/outside-kinds",
      file: "scripts/build.ts",
      message: SAYS.outside,
    },
    {
      ...AT_START,
      rule: "structure/placement",
      file: "skills/write/notes.txt",
      message: SAYS.skill,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.entries */
const entries = Effect.gen(function* entries() {
  const tree = {
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/kit.ts": MODULE_SOURCE,
    "libs/kit/src/shared/index.ts": MODULE_SOURCE,
  };
  const whole = structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });
  const diagnostics = yield* lintTree(tree, {
    ...whole,
    rules: { ...whole.rules, "structure/layered-tree": "off" },
  });

  deepStrictEqual(diagnostics, [
    { ...AT_START, rule: "structure/placement", file: "libs/kit/kit.ts", message: SAYS.script },
  ]);
  deepStrictEqual(structure({ kinds: [], ignores: ["libs/kit/kit.ts"] }).ignores, [
    "libs/kit/kit.ts",
  ]);
});

/** @hime5 wism-rules.test.plugin.trees */
const trees = Effect.gen(function* trees() {
  const diagnostics = yield* lintTree(MODULE_TREES);

  deepStrictEqual(diagnostics, MODULE_TREES_EXPECTED);
});

/** @hime5 wism-rules.test.plugin.two-languages */
const twoLanguages = Effect.gen(function* twoLanguages() {
  const diagnostics = yield* lintTree({
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/src/a/index.ts": `import { b } from "../b/index.ts";\nexport const a = b;\n`,
    "libs/kit/src/b/index.ts": "export const b = 1;\n",
    "libs/kit/Cargo.toml": `[package]\nname = "kit"\n`,
    "libs/kit/src/lib.rs": "mod a;\nmod b;\n",
    "libs/kit/src/a/mod.rs": "pub struct X;\n",
    "libs/kit/src/b/mod.rs": "use crate::a::X;\n",
  });

  deepStrictEqual(diagnostics, []);
});

/** @hime5 wism-rules.test.plugin.inline-modules */
const inlineModules = Effect.gen(function* inlineModules() {
  const diagnostics = yield* lintTree(
    {
      "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
      "libs/core/src/lib.rs": "mod a;\nmod b;\n",
      "libs/core/src/a.rs":
        "pub mod consts { use super::names::NAME; pub const X: u8 = 1; }\npub mod names { use super::consts::X; pub const NAME: u8 = 1; }\npub mod lex;\n",
      "libs/core/src/a/lex.rs": "pub struct Token;\n",
      "libs/core/src/b.rs":
        "use crate::a::consts::X;\nuse crate::a::names;\nuse crate::a::lex::Token;\n",
    },
    structure({ kinds: [moduleTree({ paths: ["libs/*"], language: "rust" })] }),
  );

  deepStrictEqual(diagnostics, [
    {
      rule: "structure/public-api",
      file: "libs/core/src/b.rs",
      line: 3,
      column: 5,
      message: `reaches into crate::a past its entry file (crate::a::lex::Token). ${SAYS.ownEntry}`,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.package-entries */
const packageEntries = Effect.gen(function* packageEntries() {
  const diagnostics = yield* lintTree(
    {
      "libs/kit/package.json": `{ "exports": { ".": "./src/index.ts", "./parse": "./src/parse/index.ts", "./lex": "./src/parse/lex.ts" } }`,
      "libs/kit/src/index.ts": MODULE_SOURCE,
      "libs/kit/src/parse/index.ts": MODULE_SOURCE,
      "libs/kit/src/parse/lex.ts": MODULE_SOURCE,
    },
    structure({ kinds: [moduleTree({ paths: ["libs/*"] })] }),
  );

  deepStrictEqual(diagnostics, [
    {
      rule: "structure/public-api",
      file: "libs/kit/package.json",
      line: 1,
      column: 83,
      message: `reaches into libs/kit/src/parse past its entry file (./src/parse/lex.ts). ${SAYS.ownEntry}`,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.asked-files */
const askedFiles = Effect.gen(function* askedFiles() {
  const whole = yield* lintTree(MISPLACED);
  const asked = yield* Effect.forEach(
    pipe(
      whole,
      Arr.map(({ file }) => file),
      Arr.dedupe,
    ),
    (file) => lintSettings(MISPLACED, STRUCTURE, [file]),
    { concurrency: 1 },
  );

  deepStrictEqual(Arr.flatten(asked), whole);
});

/** @hime5 wism-rules.test.plugin.skill-scripts */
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

  deepStrictEqual(diagnostics, [
    {
      rule: "structure/public-api",
      file: "plugins/kit/skills/greet/scripts/greet.ts",
      line: 1,
      column: 24,
      message: `reaches into plugins/kit/hooks past its entry file (../../../hooks/lib/index.ts). ${SAYS.ownEntry}`,
    },
    {
      rule: "structure/public-api",
      file: "plugins/kit/skills/greet/scripts/run.ts",
      line: 1,
      column: 24,
      message: `reaches into plugins/kit/hooks past its entry file (../../../hooks/lib/secret.ts). ${SAYS.ownEntry}`,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.idle-paths */
const idlePaths = Effect.gen(function* idlePaths() {
  const { message } = yield* lintTree(
    { "libs/kit/package.json": `{ "name": "kit" }`, "libs/kit/kit.ts": MODULE_SOURCE },
    structure({ kinds: [moduleTree({ paths: ["lib/*", "libs/*"] })] }),
  ).pipe(Effect.flip);

  deepStrictEqual(
    message,
    'structure/layered-tree が失敗した: paths "lib/*" of the kind module-tree matches no directory that holds package.json',
  );
});

/** @hime5 wism-rules.test.plugin.layers */
const layers = Effect.gen(function* layers() {
  const tree = {
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/kit.ts": MODULE_SOURCE,
    "libs/kit/src/index.ts": MODULE_SOURCE,
    "skills/write/SKILL.md": "# write\n",
    "skills/write/notes.txt": "x\n",
  };
  const whole = structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });
  const both = [
    { ...AT_START, rule: "structure/placement", file: "libs/kit/kit.ts", message: SAYS.script },
    {
      ...AT_START,
      rule: "structure/placement",
      file: "skills/write/notes.txt",
      message: SAYS.skill,
    },
  ];
  const beside = yield* lintTree(tree, { extends: [whole, structure({ kinds: [skill()] })] });
  const above = yield* lintTree(tree, { extends: [whole], ...structure({ kinds: [skill()] }) });
  const twice = yield* lintTree(tree, {
    extends: [{ extends: [whole] }, structure({ kinds: [skill()] }), whole],
  });

  deepStrictEqual(beside, both);
  deepStrictEqual(above, both);
  deepStrictEqual(twice, both);
});

/** @hime5 wism-rules.test.plugin.overlap */
const overlap = Effect.gen(function* overlap() {
  const diagnostics = yield* lintTree(
    {
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/kit.ts": MODULE_SOURCE,
      "libs/kit/src/index.ts": `import { lex } from "./parse/lex.ts";\nexport const run = lex;\n`,
      "libs/kit/src/parse/index.ts": `export { lex } from "./lex.ts";\n`,
      "libs/kit/src/parse/lex.ts": MODULE_SOURCE,
    },
    structure({ kinds: [moduleTree({ paths: ["libs/*"] }), moduleTree({ paths: ["libs/kit"] })] }),
  );

  deepStrictEqual(diagnostics, [
    { ...AT_START, rule: "structure/placement", file: "libs/kit/kit.ts", message: SAYS.script },
    {
      rule: "structure/public-api",
      file: "libs/kit/src/index.ts",
      line: 1,
      column: 21,
      message: `reaches into libs/kit/src/parse past its entry file (./parse/lex.ts). ${SAYS.ownEntry}`,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.action */
const ACTION: Kind = {
  name: "action",
  marker: "action.yml",
  paths: [".github/actions/*"],
  placements: [
    { files: ["**/*.ts"], allow: ["*.ts"], message: "sits in a directory of the action." },
  ],
};

/** @hime5 wism-rules.test.plugin.hand-written */
const handWritten = Effect.gen(function* handWritten() {
  const other = { ...ACTION, placements: [{ files: ["**/*.ts"], allow: [] }] };
  const found = yield* lintTree(
    {
      ".github/actions/greet/action.yml": "name: greet\n",
      ".github/actions/greet/lib/tell.ts": MODULE_SOURCE,
    },
    structure({ kinds: [ACTION, other] }),
  );

  deepStrictEqual(found, [
    {
      ...AT_START,
      rule: "structure/placement",
      file: ".github/actions/greet/lib/tell.ts",
      message: "sits in a directory of the action.",
    },
    {
      ...AT_START,
      rule: "structure/placement",
      file: ".github/actions/greet/lib/tell.ts",
      message: 'sits where the kind "action" does not allow it.',
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.unreadable */
interface Unreadable {
  readonly kind: object;
  readonly field: string;
  readonly reason: string;
}

/** @hime5 wism-rules.test.plugin.misspelt */
const MISSPELT = { ...ACTION, placement: ACTION.placements };

/** @hime5 wism-rules.test.plugin.other-directory */
const OTHER_DIRECTORY = {
  name: "module-tree",
  marker: "package.json",
  tree: { language: "typescript", dir: "lib" },
};

/** @hime5 wism-rules.test.plugin.excluding-glob */
const EXCLUDING_GLOB =
  'Expected globs that name what belongs to the kind, without one that starts with "!"';

/** @hime5 wism-rules.test.plugin.allowing-all */
const ALLOWING_ALL = "Expected an allow list that leaves out some of the files it is about";

const placing = (files: readonly string[], allow: readonly string[]): Kind => ({
  ...ACTION,
  placements: [{ files, allow }],
});

/** @hime5 wism-rules.test.plugin.unreadable-kinds */
const UNREADABLE_KINDS: readonly Unreadable[] = [
  { kind: MISSPELT, field: `["placement"]`, reason: "Expected no excess property" },
  { kind: OTHER_DIRECTORY, field: `["tree"]["dir"]`, reason: 'Expected "src" | ""' },
  { kind: skill({ paths: ["**", "!skills/write"] }), field: `["paths"]`, reason: EXCLUDING_GLOB },
  {
    kind: placing(["**/*.ts", "!**/*.d.ts"], []),
    field: `["placements"][0]["files"]`,
    reason: EXCLUDING_GLOB,
  },
  {
    kind: placing(["**/*.ts"], ["*.ts", "!a.ts"]),
    field: `["placements"][0]["allow"]`,
    reason: EXCLUDING_GLOB,
  },
  { kind: placing(["**/*.ts"], ["**"]), field: `["placements"][0]`, reason: ALLOWING_ALL },
  { kind: placing(["**/*.ts"], ["a", "**/*"]), field: `["placements"][0]`, reason: ALLOWING_ALL },
  {
    kind: placing(["**/*.ts", "**/*.js"], ["**/*.js", "**/*.ts"]),
    field: `["placements"][0]`,
    reason: ALLOWING_ALL,
  },
  {
    kind: placing(["**/*.ts"], ["**/*.{js,{mts,ts}}"]),
    field: `["placements"][0]`,
    reason: ALLOWING_ALL,
  },
  {
    kind: placing(["scripts/**/*.{ts,js}"], ["*/**/*.?s"]),
    field: `["placements"][0]`,
    reason: ALLOWING_ALL,
  },
  { kind: placing(["**/*.ts"], ["*", "*/**"]), field: `["placements"][0]`, reason: ALLOWING_ALL },
  { kind: placing(["[a-z].ts"], ["**"]), field: `["placements"][0]`, reason: ALLOWING_ALL },
];

/** @hime5 wism-rules.test.plugin.leaving-out */
const LEAVING_OUT: readonly Kind[] = [
  placing(["**/*.{ts,js}"], ["**/*.ts"]),
  placing(["**/*.ts"], ["*.ts", "*/*.ts", "*/*/*.ts"]),
  placing(["**/*.ts"], ["**/[a-z]*.ts"]),
  placing(["**/*.ts"], ["**/index.ts"]),
  placing(["**/*.ts"], ["**/*file.ts"]),
  placing(["[a-z].ts"], ["a.ts"]),
];

/** @hime5 wism-rules.test.plugin.readable-settings */
const readableSettings = Effect.gen(function* readableSettings() {
  const found = yield* lintTree(
    { ".github/actions/greet/action.yml": "name: greet\n" },
    structure({ kinds: LEAVING_OUT }),
  );

  deepStrictEqual(found, []);
});

/** @hime5 wism-rules.test.plugin.unreadable-settings */
const unreadableSettings = Effect.forEach(
  UNREADABLE_KINDS,
  ({ kind, field, reason }) =>
    Effect.gen(function* unreadableKind() {
      const { message } = yield* Effect.flip(
        lintTree(
          { "libs/kit/package.json": "{}" },
          { ...structure({ kinds: [] }), settings: { structure: { kinds: { written: kind } } } },
        ),
      );

      deepStrictEqual(
        message,
        `structure/layered-tree が失敗した: ${reason}\n  at ["kinds"]["written"]${field}`,
      );
    }),
  { concurrency: 1, discard: true },
);

/** @hime5 wism-rules.test.plugin.packaged-plugin */
const packagedPlugin = Effect.gen(function* packagedPlugin() {
  const found = yield* lintTree({
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/plugin.ts": MODULE_SOURCE,
    "libs/kit/hooks/plugin.ts": MODULE_SOURCE,
    "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
    "libs/core/src/lib.rs": "",
  });

  deepStrictEqual(found, [
    {
      ...AT_START,
      rule: "structure/placement",
      file: "libs/kit/hooks/plugin.ts",
      message: SAYS.script,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.whole-tree */
const wholeTree = Effect.gen(function* wholeTree() {
  const found = yield* lintTree(
    {
      "plugins/kit/package.json": `{ "name": "kit" }`,
      "plugins/kit/plugin.ts": `import "./hooks/start.ts";\n`,
      "plugins/kit/hooks/start.ts": MODULE_SOURCE,
    },
    structure({ kinds: [moduleTree({ dir: "" })] }),
  );

  deepStrictEqual(found, [
    {
      rule: "structure/public-api",
      file: "plugins/kit/plugin.ts",
      line: 1,
      column: 8,
      message: `reaches into plugins/kit/hooks past its entry file (./hooks/start.ts). ${SAYS.ownEntry}`,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.without-kinds */
const withoutKinds = Effect.gen(function* withoutKinds() {
  const { plugins = {}, rules = {} } = structure({ kinds: [] });
  const found = yield* lintTree(
    { "libs/kit/src/index.ts": MODULE_SOURCE, "notes.md": "x\n" },
    { plugins, rules },
  );

  deepStrictEqual(found, [
    {
      ...AT_START,
      rule: "structure/outside-kinds",
      file: "libs/kit/src/index.ts",
      message: SAYS.outside,
    },
  ]);
});

/** @hime5 wism-rules.test.plugin.one-line */
const oneLine = Effect.gen(function* oneLine() {
  const found = yield* lintTree(REPEATED_IMPORTS);

  deepStrictEqual(found, REPEATED_IMPORTS_EXPECTED);
});

/** @hime5 wism-rules.test.lint-structure.timeout */
const TIMEOUT = 60_000;

const graded = (settings: Settings): Effect.Effect<readonly Found[], ToolError, ToolServices> =>
  lintSettings(LINT_STRUCTURE_TREE, settings);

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

/** @hime5 wism-rules.test.lint-structure.unmatched-paths */
const UNMATCHED_PATHS =
  'structure/layered-tree が失敗した: paths "libs/*/" of the kind module-tree matches no directory that holds package.json\npaths "libs/*/" of the kind module-tree matches no directory that holds Cargo.toml';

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
    "replacing the rules of structure() turns the other rules off",
    () =>
      Effect.gen(function* replacedRulesRun() {
        const found = yield* graded(replacedRules());

        deepStrictEqual(found, []);
      }),
    { timeout: TIMEOUT },
  );

  it.effect(
    "a rule named without its plugin fails the run",
    () =>
      Effect.gen(function* bareRuleNameRun() {
        const { message } = yield* Effect.flip(graded(bareRuleName()));

        deepStrictEqual(
          message,
          'rules の id が plugins のどのルールにも無い\n  ["rules"]["wildcard-export"]',
        );
      }),
    { timeout: TIMEOUT },
  );

  it.effect(
    "paths with a trailing slash fail the run",
    () =>
      Effect.gen(function* trailingSlashRun() {
        const { message } = yield* Effect.flip(graded(trailingSlash()));

        deepStrictEqual(message, UNMATCHED_PATHS);
      }),
    { timeout: TIMEOUT },
  );
});

layer(nodeServices)("structure", (it) => {
  it.effect("accepts a workspace, crate and skill laid out as modules", () => accepts);

  it.effect("reports files outside the layout or outside every kind, and layers", () => reports);

  it.effect("follows the entries set over structure() and keeps its ignores", () => entries);

  it.effect("fails the run when paths match no marker file", () => idlePaths);

  it.effect("keeps every finding of a file when only that file is asked for", () => askedFiles);
});

layer(nodeServices)("module trees of structure", (it) => {
  it.effect("checks entries, wildcards and cycles in module trees", () => trees);

  it.effect(
    "keeps the modules of a workspace and a crate in one directory apart",
    () => twoLanguages,
  );

  it.effect("counts an inline module of a crate as part of its file", () => inlineModules);

  it.effect("reports an export of a workspace past an entry file", () => packageEntries);

  it.effect(
    "checks the imports of a skill's scripts in the module tree around the skill",
    () => skillScripts,
  );

  it.effect("reports each of several imports past an entry file", () => oneLine);
});

layer(nodeServices)("kinds of structure", (it) => {
  it.effect("adds up the kinds of every structure() that the settings layer", () => layers);

  it.effect("reports a file that two kinds own once", () => overlap);

  it.effect("applies kinds written by hand, each with its own message", () => handWritten);

  it.effect("fails the run when a kind has a field it cannot read", () => unreadableSettings);

  it.effect("takes an allow list that leaves out a file it is about", () => readableSettings);

  it.effect("lets a workspace hold a plugin.ts beside src", () => packagedPlugin);

  it.effect("takes a whole workspace as the module tree", () => wholeTree);

  it.effect("reports every source file when no kind is set", () => withoutKinds);
});
