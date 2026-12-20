import { Array as Arr, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import { MODULE_TREE, moduleTree, skill } from "./presets.ts";

test("adds paths only when they are given", () => {
  expect(moduleTree()).not.toHaveProperty("paths");
  expect(moduleTree({ paths: ["libs/*"] })).toHaveProperty("paths", ["libs/*"]);
  expect(skill({ paths: ["skills/*"] })).toHaveProperty("paths", ["skills/*"]);
});

test("names each kind after its architecture and finds it by its marker file", () => {
  expect(
    pipe(
      [moduleTree(), moduleTree({ language: "rust" }), skill()],
      Arr.map(({ name, marker }) => [name, marker]),
    ),
  ).toStrictEqual([
    [MODULE_TREE, "package.json"],
    [MODULE_TREE, "Cargo.toml"],
    ["skill", "SKILL.md"],
  ]);
});

test("lays out a module tree under src with index files as entries", () => {
  expect(moduleTree()).toHaveProperty("tree.entries", ["index.*"]);
  expect(moduleTree({ language: "rust" })).toHaveProperty("tree.entries", ["mod.rs"]);
  expect(moduleTree({ language: "rust" })).toHaveProperty("tree.language", "rust");
  expect(skill()).not.toHaveProperty("tree");
});
