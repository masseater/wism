import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import {
  Array as Arr,
  Effect,
  FileSystem,
  ManagedRuntime,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect/PlatformError";
import { afterAll, expect, test } from "vite-plus/test";

import type { Diagnostic, WismConfig } from "#/config/index.ts";
import type { WismError } from "#/errors.ts";
import { moduleTree, skill } from "#/kind/index.ts";
import { lint } from "#/lint.ts";

import { structure } from "./preset.ts";

/** @hime5 wism.test.preset.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 wism.test.preset.module-source */
const MODULE = "export const value = 1;\n";

/** @hime5 wism.test.preset.preset */
const PRESET: WismConfig = structure({
  kinds: [
    moduleTree({ paths: ["libs/kit", "libs/tree"] }),
    moduleTree({ paths: ["libs/core", "libs/tcore"], language: "rust" }),
    skill(),
  ],
});

const lintTree = (
  tree: Readonly<Record<string, string>>,
  config: WismConfig = PRESET,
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
          yield* fileSystem.writeFileString(file, text);
        }),
      { concurrency: 1 },
    );
    const files = pipe(
      Rec.keys(tree),
      Arr.filter((name) => !Str.includes("node_modules/")(name)),
    );
    return yield* lint({ root, files, config });
  }).pipe(Effect.scoped);

const found = (diagnostics: readonly Diagnostic[]): readonly string[] =>
  pipe(
    diagnostics,
    Arr.map(({ rule, path, line }) => `${rule} ${path}:${String(line)}`),
  );

test("accepts a workspace, crate and skill laid out as modules", () =>
  Effect.gen(function* accepts() {
    const diagnostics = yield* lintTree({
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/vite.config.ts": MODULE,
      "libs/kit/alchemy.run.ts": MODULE,
      "libs/kit/env.d.ts": MODULE,
      "libs/kit/bin/kit.ts": `import { run } from "../src/index.ts";\nrun();\n`,
      "libs/kit/src/index.ts": `export { run } from "./run-kit/index.ts";\n`,
      "libs/kit/src/run-kit/index.ts": `export { run } from "./run.ts";\n`,
      "libs/kit/src/run-kit/run.ts": `import { job } from "../job/index.ts";\nexport const run = () => job;\n`,
      "libs/kit/src/job/index.ts": `export const job = 1;\n`,
      "libs/kit/README.md": "[run](./src/index.ts)\n",
      "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
      "libs/core/src/lib.rs": "mod sync_notes;\nmod note;\n",
      "libs/core/src/sync_notes/mod.rs": "use crate::note::Note;\n",
      "libs/core/src/note.rs": "pub struct Note;\n",
      "libs/core/tests/run.rs": "#[test]\nfn run() {}\n",
      "libs/core/benches/speed.rs": "fn main() {}\n",
      "skills/write/SKILL.md": "# write\n\n[style](references/style.md)\n",
      "skills/write/references/style.md": "# style\n",
      "skills/write/usecases/draft.md": "# draft\n",
      "skills/write/scripts/check.ts": MODULE,
      "skills/write/assets/logo.svg": "<svg/>\n",
    });

    expect(found(diagnostics)).toStrictEqual([]);
  }).pipe(services.runPromise));

test("reports files outside the layout, layers and missing link targets", () =>
  Effect.gen(function* reports() {
    const diagnostics = yield* lintTree({
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/kit.ts": MODULE,
      "libs/kit/scripts/build.ts": MODULE,
      "libs/kit/src/index.ts": MODULE,
      "libs/kit/src/features/run-kit/index.ts": MODULE,
      "libs/kit/README.md": "[gone](./docs/gone.md)\n",
      "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
      "libs/core/src/lib.rs": "mod shared;\n",
      "libs/core/src/shared/mod.rs": "pub struct Note;\n",
      "libs/core/examples/demo.rs": "fn main() {}\n",
      "skills/write/SKILL.md": "# write\n",
      "skills/write/notes.txt": "x\n",
    });

    expect(found(diagnostics)).toStrictEqual([
      "structure/placement libs/core/examples/demo.rs:1",
      "structure/layered-tree libs/core/src/shared:1",
      "structure/link-target libs/kit/README.md:1",
      "structure/placement libs/kit/kit.ts:1",
      "structure/placement libs/kit/scripts/build.ts:1",
      "structure/layered-tree libs/kit/src/features:1",
      "structure/placement skills/write/notes.txt:1",
    ]);
  }).pipe(services.runPromise));

test("follows the severities set over the preset and keeps its ignores", () =>
  Effect.gen(function* severities() {
    const tree = {
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/kit.ts": MODULE,
      "libs/kit/src/shared/index.ts": MODULE,
    };
    const diagnostics = yield* lintTree(tree, {
      ...PRESET,
      rules: { ...PRESET.rules, "structure/placement": "warn", "structure/layered-tree": "off" },
    });

    expect(
      pipe(
        diagnostics,
        Arr.map(({ rule, severity }) => `${severity} ${rule}`),
      ),
    ).toStrictEqual(["warn structure/placement"]);
    expect(structure({ kinds: [], ignores: ["libs/kit/kit.ts"] }).ignores).toStrictEqual([
      "libs/kit/kit.ts",
    ]);
  }).pipe(services.runPromise));

test("turns on only the rules of the chosen presets", () =>
  Effect.gen(function* chosen() {
    const kinds = [moduleTree({ paths: ["libs/*"] })];
    const diagnostics = yield* lintTree(
      {
        "libs/kit/package.json": `{ "name": "kit" }`,
        "libs/kit/kit.ts": MODULE,
        "libs/kit/src/index.ts": `export * from "./ask/index.ts";\n`,
        "libs/kit/src/ask/index.ts": MODULE,
        "libs/kit/README.md": "[gone](./gone.md)\n",
      },
      structure({ kinds, presets: ["placement", "links"] }),
    );

    expect(found(diagnostics)).toStrictEqual([
      "structure/link-target libs/kit/README.md:1",
      "structure/placement libs/kit/kit.ts:1",
    ]);
    expect(structure({ kinds, presets: [] }).rules).toStrictEqual({});
  }).pipe(services.runPromise));

test("checks entries, wildcards and cycles in module trees", () =>
  Effect.gen(function* trees() {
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
      "libs/tcore/src/parse/mod.rs":
        "pub mod lex;\npub use self::lex::*;\nuse crate::emit::write;\n",
      "libs/tcore/src/parse/lex.rs": "pub struct Token;\n",
      "libs/tcore/src/emit.rs": "use crate::parse::Token;\npub fn write() {}\n",
    });

    expect(found(diagnostics)).toStrictEqual([
      "structure/module-cycle libs/tcore/src/emit.rs:1",
      "structure/public-api libs/tcore/src/lib.rs:3",
      "structure/wildcard-export libs/tcore/src/parse/mod.rs:2",
      "structure/module-cycle libs/tcore/src/parse/mod.rs:3",
      "structure/module-cycle libs/tree/src/ask/index.ts:1",
      "structure/public-api libs/tree/src/index.ts:2",
      "structure/wildcard-export libs/tree/src/parse/index.ts:1",
      "structure/module-cycle libs/tree/src/tell/index.ts:1",
    ]);
  }).pipe(services.runPromise));
