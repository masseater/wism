import { Array as Arr, Order, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import { moduleTree, skill } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

import { LAYERED_TREE, PLACEMENT, checkPlacement } from "./placement.ts";

/** @hime5 wism.test.placement.kinds */
const KINDS = [moduleTree(), moduleTree({ language: "rust" }), skill()];

/** @hime5 wism.test.placement.trees */
const TREES = [
  moduleTree({ paths: ["libs/tree"] }),
  moduleTree({ paths: ["plugins/*"], dir: "" }),
  moduleTree({ language: "rust" }),
];

const found = (
  files: readonly string[],
  kinds: readonly Kind[] = KINDS,
): readonly (readonly [string, string])[] =>
  pipe(
    checkPlacement(makeLayout(kinds)(files)),
    Arr.map(({ path, rule }) => [path, rule] as const),
    Arr.sortWith(([path]) => path, Order.String),
  );

test("accepts workspaces, crates and skills laid out as modules", () => {
  expect(
    found([
      "libs/kit/package.json",
      "libs/kit/vite.config.ts",
      "libs/kit/bin/kit.ts",
      "libs/kit/src/index.ts",
      "libs/kit/src/run-kit/index.ts",
      "libs/kit/src/run-kit/text.ts",
      "crates/core/Cargo.toml",
      "crates/core/build.rs",
      "crates/core/src/lib.rs",
      "crates/core/src/sync_notes/mod.rs",
      "skills/write/SKILL.md",
      "skills/write/references/style.md",
    ]),
  ).toStrictEqual([]);
});

test("reports files outside the layout", () => {
  expect(
    found([
      "libs/kit/package.json",
      "libs/kit/kit.ts",
      "crates/core/Cargo.toml",
      "crates/core/conformance/lib.rs",
      "skills/write/SKILL.md",
      "skills/write/notes.txt",
    ]),
  ).toStrictEqual([
    ["crates/core/conformance/lib.rs", PLACEMENT],
    ["libs/kit/kit.ts", PLACEMENT],
    ["skills/write/notes.txt", PLACEMENT],
  ]);
});

test("gives each file to the innermost marker", () => {
  expect(
    found([
      "libs/kit/package.json",
      "libs/kit/src/index.ts",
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

test("reports a layer of feature-sliced design or vertical slices in a module tree", () => {
  expect(
    found(
      [
        "libs/tree/package.json",
        "libs/tree/src/index.ts",
        "libs/tree/src/app/index.ts",
        "libs/tree/src/entities/note/index.ts",
        "libs/tree/src/entities/note/model/note.ts",
        "libs/tree/src/features/parse/index.ts",
        "libs/tree/src/pages/home/index.ts",
        "libs/tree/src/processes/sync/index.ts",
        "libs/tree/src/shared/lib/text.ts",
        "libs/tree/src/widgets/menu/index.ts",
        "libs/tree/src/parse/shared/index.ts",
        "libs/tree/src/shared.ts",
        "plugins/kit/.claude-plugin/plugin.json",
        "plugins/kit/package.json",
        "plugins/kit/hooks/index.ts",
        "plugins/kit/shared/index.ts",
        "crates/core/Cargo.toml",
        "crates/core/src/lib.rs",
        "crates/core/src/widgets/mod.rs",
      ],
      TREES,
    ),
  ).toStrictEqual([
    ["crates/core/src/widgets", LAYERED_TREE],
    ["libs/tree/src/app", LAYERED_TREE],
    ["libs/tree/src/entities", LAYERED_TREE],
    ["libs/tree/src/features", LAYERED_TREE],
    ["libs/tree/src/pages", LAYERED_TREE],
    ["libs/tree/src/processes", LAYERED_TREE],
    ["libs/tree/src/shared", LAYERED_TREE],
    ["libs/tree/src/widgets", LAYERED_TREE],
    ["plugins/kit/shared", LAYERED_TREE],
  ]);
});
