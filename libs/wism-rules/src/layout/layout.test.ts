import { Array as Arr, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import { moduleTree, skill } from "#/kind/index.ts";

import { makeLayout } from "./layout.ts";

/** @hime5 wism.test.layout.files */
const FILES: readonly string[] = [
  "package.json",
  "src/index.ts",
  "libs/kit/package.json",
  "libs/kit/src/login/index.ts",
  "libs/kit/src/login/run.ts",
  "libs/kit/native/Cargo.toml",
  "libs/kit/native/src/lib.rs",
  "skills/write/SKILL.md",
];

/** @hime5 wism.test.layout.layout */
const layout = makeLayout([moduleTree(), moduleTree({ language: "rust" }), skill()])(FILES);

const owners = (path: string): readonly string[] =>
  pipe(
    layout.owners(path),
    Arr.map(({ dir }) => dir),
  );

test("finds markers at the root and in nested directories", () => {
  expect(
    pipe(
      layout.instances,
      Arr.map(({ kind, dir }) => [kind.name, dir]),
    ),
  ).toStrictEqual([
    ["module-tree", ""],
    ["module-tree", "libs/kit"],
    ["module-tree", "libs/kit/native"],
    ["skill", "skills/write"],
  ]);
});

test("gives each file to the nearest directory with a marker", () => {
  expect(owners("src/index.ts")).toStrictEqual([""]);
  expect(owners("libs/kit/src/login/run.ts")).toStrictEqual(["libs/kit"]);
  expect(owners("libs/kit/native/src/lib.rs")).toStrictEqual(["libs/kit/native"]);
  expect(owners("skills/write/SKILL.md")).toStrictEqual(["skills/write"]);
});

test("limits a kind to its paths", () => {
  const limited = makeLayout([moduleTree({ paths: ["libs/*"] })])(FILES);

  expect(
    pipe(
      limited.instances,
      Arr.map(({ dir }) => dir),
    ),
  ).toStrictEqual(["libs/kit"]);
  expect(limited.owners("src/index.ts")).toStrictEqual([]);
});

test("knows which files and directories exist", () => {
  expect(
    pipe(
      ["libs/kit/src/login/run.ts", "libs/kit/src", "", "libs/kit/src/logout"],
      Arr.map(layout.exists),
    ),
  ).toStrictEqual([true, true, true, false]);
});
