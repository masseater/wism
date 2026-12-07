import { Array as Arr, Order, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import { moduleTree, skill, verticalSliceArchitecture } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

import { CROWDED_SLICE, LAYER_NAME, LOOSE_FILE, PLACEMENT, checkPlacement } from "./placement.ts";

const KINDS = [
  verticalSliceArchitecture({ paths: ["libs/kit"] }),
  verticalSliceArchitecture({ language: "rust" }),
  moduleTree({ paths: ["libs/tree"] }),
  skill(),
];

const found = (files: readonly string[]): readonly (readonly [string, string])[] =>
  pipe(
    checkPlacement(makeLayout(KINDS)(files)),
    Arr.map(({ path, rule }) => [path, rule] as const),
    Arr.sortWith(([path]) => path, Order.String),
  );

test("accepts layered workspaces and crates", () => {
  expect(
    found([
      "libs/kit/package.json",
      "libs/kit/vite.config.ts",
      "libs/kit/bin/kit.ts",
      "libs/kit/src/app/index.ts",
      "libs/kit/src/features/run-kit/index.ts",
      "libs/kit/src/shared/lib/text.ts",
      "crates/core/Cargo.toml",
      "crates/core/build.rs",
      "crates/core/src/lib.rs",
      "crates/core/src/features.rs",
      "crates/core/src/features/sync_notes/mod.rs",
      "skills/write/SKILL.md",
      "skills/write/references/style.md",
    ]),
  ).toStrictEqual([]);
});

test("reports files outside the layout once per place", () => {
  expect(
    found([
      "libs/kit/package.json",
      "libs/kit/kit.ts",
      "libs/kit/src/index.ts",
      "libs/kit/src/utils/a.ts",
      "libs/kit/src/utils/b.ts",
      "crates/core/Cargo.toml",
      "crates/core/conformance/lib.rs",
      "crates/core/src/utils.rs",
      "skills/write/SKILL.md",
      "skills/write/notes.txt",
    ]),
  ).toStrictEqual([
    ["crates/core/conformance/lib.rs", PLACEMENT],
    ["crates/core/src/utils.rs", LAYER_NAME],
    ["libs/kit/kit.ts", PLACEMENT],
    ["libs/kit/src/index.ts", LOOSE_FILE],
    ["libs/kit/src/utils", LAYER_NAME],
    ["skills/write/notes.txt", PLACEMENT],
  ]);
});

test("gives each file to the innermost marker", () => {
  expect(
    found([
      "libs/kit/package.json",
      "libs/kit/src/app/index.ts",
      "libs/kit/native/Cargo.toml",
      "libs/kit/native/src/lib.rs",
    ]),
  ).toStrictEqual([]);
});

test("accepts any directory under src in a module tree", () => {
  expect(
    found([
      "libs/tree/package.json",
      "libs/tree/bin/tree.ts",
      "libs/tree/src/index.ts",
      "libs/tree/src/parse/index.ts",
      "libs/tree/src/parse/tokens.ts",
    ]),
  ).toStrictEqual([]);
});

const FIRST_PART = 1;
const PARTS_OVER_LIMIT = 41;

const many = (dir: string): readonly string[] =>
  pipe(
    Arr.range(FIRST_PART, PARTS_OVER_LIMIT),
    Arr.map((index) => `${dir}/part-${String(index)}.ts`),
  );

test("reports an app layer or slice that holds too many modules", () => {
  expect(
    found([
      "libs/kit/package.json",
      ...many("libs/kit/src/app"),
      ...many("libs/kit/src/features/run-kit"),
      "libs/kit/src/features/read-kit/index.ts",
      "libs/kit/src/features/read-kit/read.test.ts",
    ]),
  ).toStrictEqual([
    ["libs/kit/src/app", CROWDED_SLICE],
    ["libs/kit/src/features/run-kit", CROWDED_SLICE],
  ]);
});
