import { Array as Arr, Order, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import { moduleTree, skill, verticalSliceArchitecture } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

import {
  CROWDED_SLICE,
  LAYERED_TREE,
  LAYER_NAME,
  LOOSE_FILE,
  PLACEMENT,
  checkPlacement,
} from "./placement.ts";

/**
 * Default layout for the placement cases: two vertical-slice workspaces (one TypeScript, one Rust),
 * a module-tree workspace and the skill kind.
 * @hime5 wism.test.placement.kinds
 */
const KINDS = [
  verticalSliceArchitecture({ paths: ["libs/kit"] }),
  verticalSliceArchitecture({ language: "rust" }),
  moduleTree({ paths: ["libs/tree"] }),
  skill(),
];

/**
 * Module-tree layouts in a workspace, a plugin glob with no source directory and Rust crates, used
 * to check that layer names are refused inside trees.
 * @hime5 wism.test.placement.trees
 */
const TREES = [
  moduleTree({ paths: ["libs/tree"] }),
  moduleTree({ paths: ["plugins/*"], dir: "" }),
  moduleTree({ language: "rust" }),
];

/**
 * Runs the placement check over a list of files under a layout and returns each finding as a sorted
 * path and rule pair for easy comparison.
 */
const found = (
  files: readonly string[],
  kinds: readonly Kind[] = KINDS,
): readonly (readonly [string, string])[] =>
  pipe(
    checkPlacement(makeLayout(kinds)(files)),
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

/**
 * Index of the first generated module file when filling a directory past its module limit.
 * @hime5 wism.test.placement.first-part
 */
const FIRST_PART = 1;

/**
 * Count of generated modules that exceeds what an app layer or slice may hold, so the crowded-slice
 * rule fires.
 * @hime5 wism.test.placement.parts-over-limit
 */
const PARTS_OVER_LIMIT = 41;

/** Generates enough module file paths in one directory to go over the per-slice module limit. */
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
