import { Array as Arr, Option, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import type { Kind } from "#/kind/index.ts";

import { makeLayout } from "./layout.ts";
import type { Position } from "./position.ts";

/**
 * Repository file list with a root workspace, a nested workspace with a Rust crate, and a skill,
 * used to locate markers and layers.
 * @hime5 wism.test.layout.files
 */
const FILES: readonly string[] = [
  "package.json",
  "src/app/index.ts",
  "libs/kit/package.json",
  "libs/kit/src/features/auth/login/index.ts",
  "libs/kit/src/features/auth/login/model/run.ts",
  "libs/kit/src/entities/job/index.ts",
  "libs/kit/src/shared/lib/text.ts",
  "libs/kit/native/Cargo.toml",
  "libs/kit/native/src/lib.rs",
  "libs/kit/native/src/features/sync_notes/mod.rs",
  "libs/kit/native/src/shared/text.rs",
  "skills/write/SKILL.md",
];

/**
 * Layer order of the feature-sliced layout shared by the workspace and crate kinds in these tests.
 * @hime5 wism.test.layout.order
 */
const ORDER: readonly string[] = ["app", "pages", "widgets", "features", "entities", "shared"];

/**
 * Layers that are split into slices in the test kinds.
 * @hime5 wism.test.layout.sliced
 */
const SLICED: readonly string[] = ["pages", "widgets", "features", "entities"];

/**
 * TypeScript workspace kind recognized by package.json with layered sources under src.
 * @hime5 wism.test.layout.workspace
 */
const WORKSPACE: Kind = {
  name: "workspace",
  marker: "package.json",
  layers: {
    dir: "src",
    files: ["**/*.ts"],
    order: ORDER,
    sliced: SLICED,
    segmented: ["shared"],
    entries: ["index.*"],
  },
};

/**
 * Workspace, Rust crate and skill kinds that the layout under test recognizes.
 * @hime5 wism.test.layout.kinds
 */
const KINDS: readonly Kind[] = [
  WORKSPACE,
  {
    name: "crate",
    marker: "Cargo.toml",
    layers: {
      dir: "src",
      files: ["**/*.rs"],
      order: ORDER,
      sliced: SLICED,
      segmented: ["shared"],
      loose: ["lib.rs", "main.rs", "bin/**"],
      moduleFiles: true,
    },
  },
  { name: "skill", marker: "SKILL.md" },
];

/**
 * Layout computed once from the test kinds and file list, shared by every test.
 * @hime5 wism.test.layout.layout
 */
const layout = makeLayout(KINDS)(FILES);

/** Builds the expected position of a file inside a layer, slice and inner path. */
const layer = (name: string, slice?: string, inner?: string): Position => ({
  type: "layer",
  layer: name,
  slice: Option.fromNullishOr(slice),
  inner: Option.fromNullishOr(inner),
});

/** Lists the instance directory and position of every kind instance that contains a path. */
const positions = (path: string): readonly (readonly [string, Position])[] =>
  pipe(
    layout.located(path),
    Arr.map(({ instance, position }) => [instance.dir, position] as const),
  );

test("finds markers at the root and in nested directories", () => {
  expect(
    pipe(
      layout.instances,
      Arr.map(({ kind, dir }) => [kind.name, dir]),
    ),
  ).toStrictEqual([
    ["workspace", ""],
    ["workspace", "libs/kit"],
    ["crate", "libs/kit/native"],
    ["skill", "skills/write"],
  ]);
});

test("places files in layers, slices and segments", () => {
  expect(positions("src/app/index.ts")).toStrictEqual([["", layer("app")]]);
  expect(positions("libs/kit/src/entities/job/index.ts")).toStrictEqual([
    ["libs/kit", layer("entities", "job", "index.ts")],
  ]);
  expect(positions("libs/kit/src/shared/lib/text.ts")).toStrictEqual([
    ["libs/kit", layer("shared", "lib", "text.ts")],
  ]);
});

test("treats a directory with an entry file as a grouped slice", () => {
  expect(positions("libs/kit/src/features/auth/login/model/run.ts")).toStrictEqual([
    ["libs/kit", layer("features", "auth/login", "model/run.ts")],
  ]);
});

test("places Rust modules by file and directory", () => {
  expect(positions("libs/kit/native/src/lib.rs")).toStrictEqual([
    ["libs/kit/native", { type: "root" }],
  ]);
  expect(positions("libs/kit/native/src/features/sync_notes/mod.rs")).toStrictEqual([
    ["libs/kit/native", layer("features", "sync_notes", "mod.rs")],
  ]);
  expect(positions("libs/kit/native/src/shared/text.rs")).toStrictEqual([
    ["libs/kit/native", layer("shared", "text")],
  ]);
  expect(positions("libs/kit/native/src/features.rs")).toStrictEqual([
    ["libs/kit/native", layer("features")],
  ]);
  expect(positions("libs/kit/native/src/util.rs")).toStrictEqual([
    ["libs/kit/native", { type: "unknownLayer", layer: "util" }],
  ]);
});

test("tells loose, outside and ignored files apart", () => {
  expect(positions("libs/kit/src/index.ts")).toStrictEqual([["libs/kit", { type: "loose" }]]);
  expect(positions("libs/kit/src/utils/a.ts")).toStrictEqual([
    ["libs/kit", { type: "unknownLayer", layer: "utils" }],
  ]);
  expect(positions("libs/kit/bin/kit.ts")).toStrictEqual([["libs/kit", { type: "outside" }]]);
  expect(positions("libs/kit/README.md")).toStrictEqual([["libs/kit", { type: "ignored" }]]);
  expect(positions("skills/write/SKILL.md")).toStrictEqual([["skills/write", { type: "ignored" }]]);
});

test("limits a kind to its paths", () => {
  const limited = makeLayout([{ ...WORKSPACE, paths: ["libs/*"] }])(FILES);

  expect(
    pipe(
      limited.instances,
      Arr.map(({ dir }) => dir),
    ),
  ).toStrictEqual(["libs/kit"]);
  expect(limited.located("src/app/index.ts")).toStrictEqual([]);
});

test("knows which files and directories exist", () => {
  expect(
    pipe(
      [
        "libs/kit/src/entities/job/index.ts",
        "libs/kit/src/entities",
        "",
        "libs/kit/src/entities/user",
      ],
      Arr.map(layout.exists),
    ),
  ).toStrictEqual([true, true, true, false]);
});
