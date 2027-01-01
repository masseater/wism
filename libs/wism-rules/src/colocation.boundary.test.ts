import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { wism } from "@r_masseater/wism";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";

import { CASES } from "./colocation.test.fixture.ts";
import type { Case, Expected } from "./colocation.test.fixture.ts";
import { colocation, moduleTree, structure } from "./index.ts";

type Settings = ReturnType<typeof structure>;

type ToolError = Effect.Error<ReturnType<typeof lintFiles>>;

type ToolServices = Effect.Services<ReturnType<typeof lintFiles>>;

/** @hime5 wism-rules.test.colocation.start */
const AT_START = 1;

/** @hime5 wism-rules.test.colocation.base */
const STRUCTURE: Settings = structure({ kinds: [moduleTree(), moduleTree({ language: "rust" })] });

/** @hime5 wism-rules.test.colocation.both */
const BOTH: Settings = { extends: [STRUCTURE, colocation()] };

const findingsOf = (
  files: Case["tree"],
  settings: Settings,
): Effect.Effect<readonly Expected[], ToolError, ToolServices> =>
  lintFiles(wism(), { files, settings }).pipe(
    Effect.map(
      Arr.map(({ rule, file, line = AT_START, message }) => ({ rule, file, line, message })),
    ),
  );

const reportsCase = ({ tree, expected }: Case): Effect.Effect<void, ToolError, ToolServices> =>
  Effect.gen(function* reports() {
    const found = yield* findingsOf(tree, BOTH);

    deepStrictEqual(found, expected);
  });

const acceptsWithout = ({ tree }: Case): Effect.Effect<void, ToolError, ToolServices> =>
  Effect.gen(function* acceptsAlone() {
    const found = yield* findingsOf(tree, STRUCTURE);

    deepStrictEqual(found, []);
  });

/** @hime5 wism-rules.test.colocation.sizes */
const SIZES = { most: 20, over: 21 };

const crowdOf = (size: number): Case["tree"] => ({
  "package.json": `{ "name": "kit" }\n`,
  "src/part.test.ts": "export {};\n",
  "src/parts/part.ts": "export const part = 1;\n",
  ...pipe(
    Arr.makeBy(size, (index) => [`src/part${String(index)}.ts`, "export {};\n"] as const),
    Rec.fromEntries,
  ),
});

const binariesOf = (size: number): Case["tree"] => ({
  "Cargo.toml": `[package]\nname = "scan"\n`,
  ...pipe(
    Arr.makeBy(size, (index) => [`src/bin/tool${String(index)}.rs`, "fn main() {}\n"] as const),
    Rec.fromEntries,
  ),
});

/** @hime5 wism-rules.test.colocation.crowds */
const crowds = Effect.gen(function* crowds() {
  const most = yield* findingsOf(crowdOf(SIZES.most), BOTH);
  const more = yield* findingsOf(crowdOf(SIZES.over), BOTH);

  const binaries = yield* findingsOf(binariesOf(SIZES.over), BOTH);

  deepStrictEqual(most, []);
  deepStrictEqual(binaries, []);
  deepStrictEqual(more, [
    {
      rule: "structure/crowded-module",
      file: "src/part0.ts",
      line: 1,
      message:
        "is one of 21 files directly in src, more than 20. Group the files that belong together into modules, each in a directory of its own.",
    },
  ]);
});

/** @hime5 wism-rules.test.colocation.handed-on-enum */
const HANDED_ON_ENUM: Case["tree"] = {
  "Cargo.toml": `[package]\nname = "scan"\n`,
  "src/lib.rs": "mod kind;\nmod run;\npub use kind::Kind::*;\npub use run::go;\n",
  "src/kind.rs": "pub enum Kind { A, B }\npub const LIMIT: u8 = 1;\n",
  "src/run/mod.rs": "mod go;\npub use go::go;\n",
  "src/run/go.rs": "use crate::kind::{Kind, LIMIT};\npub fn go(_: Kind) -> u8 { LIMIT }\n",
};

/** @hime5 wism-rules.test.colocation.enum-glob */
const enumGlob = Effect.gen(function* enumGlob() {
  const found = yield* findingsOf(HANDED_ON_ENUM, {
    ...BOTH,
    rules: { "structure/wildcard-export": "off" },
  });

  deepStrictEqual(found, [
    {
      rule: "structure/symbol-lca",
      file: "src/kind.rs",
      line: 1,
      message: "declares LIMIT, used only inside src/run. Move that code there.",
    },
  ]);
});

/** @hime5 wism-rules.test.colocation.without-kinds */
const withoutKinds = Effect.gen(function* withoutKinds() {
  const { message } = yield* findingsOf(crowdOf(SIZES.most), colocation()).pipe(Effect.flip);

  deepStrictEqual(
    message,
    "structure/cohesive-exports が失敗した: no kind has a module tree. Put structure() with a moduleTree() next to colocation() in extends.",
  );
});

layer(nodeServices)("colocation", (it) => {
  it.effect.each(CASES)("$name", reportsCase);

  it.effect.each(CASES)("structure() alone: $name", acceptsWithout);

  it.effect("follows an exported glob of an enum to the enum alone", () => enumGlob);

  it.effect("fails the run without the kinds of structure()", () => withoutKinds);

  it.effect("reports a directory with more than twenty files", () => crowds);
});
