import { Array as Arr, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import {
  MODULE_TREE,
  SLICE_LAYERS,
  VERTICAL_SLICE_ARCHITECTURE,
  moduleTree,
  skill,
  verticalSliceArchitecture,
} from "./presets.ts";

test("adds paths only when they are given", () => {
  expect(moduleTree()).not.toHaveProperty("paths");
  expect(moduleTree({ paths: ["libs/*"] })).toHaveProperty("paths", ["libs/*"]);
  expect(verticalSliceArchitecture({ paths: ["apps/*"] })).toHaveProperty("paths", ["apps/*"]);
  expect(skill({ paths: ["skills/*"] })).toHaveProperty("paths", ["skills/*"]);
});

test("names each kind after its architecture and finds it by its marker file", () => {
  expect(
    pipe(
      [
        verticalSliceArchitecture(),
        verticalSliceArchitecture({ language: "rust" }),
        moduleTree(),
        moduleTree({ language: "rust" }),
        skill(),
      ],
      Arr.map(({ name, marker }) => [name, marker]),
    ),
  ).toStrictEqual([
    [VERTICAL_SLICE_ARCHITECTURE, "package.json"],
    [VERTICAL_SLICE_ARCHITECTURE, "Cargo.toml"],
    [MODULE_TREE, "package.json"],
    [MODULE_TREE, "Cargo.toml"],
    ["skill", "SKILL.md"],
  ]);
});

test("lays out vertical slices in three layers and module trees without layers", () => {
  expect(SLICE_LAYERS).toStrictEqual(["app", "features", "shared"]);
  expect(verticalSliceArchitecture()).toHaveProperty("layers.order", SLICE_LAYERS);
  expect(verticalSliceArchitecture()).toHaveProperty("layers.entries", ["index.*", "*.server.*"]);
  expect(verticalSliceArchitecture({ language: "rust" })).toHaveProperty(
    "layers.moduleFiles",
    true,
  );
  expect(moduleTree()).not.toHaveProperty("layers");
  expect(moduleTree()).toHaveProperty("tree.entries", ["index.*"]);
  expect(moduleTree({ language: "rust" })).toHaveProperty("tree.language", "rust");
  expect(skill()).not.toHaveProperty("layers");
});
