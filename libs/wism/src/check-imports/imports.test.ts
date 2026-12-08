import { Array as Arr, String as Str, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import type { GraphEdge } from "#/config/index.ts";
import type { Finding } from "#/finding.ts";
import { skill, verticalSliceArchitecture } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

import {
  CROSS_SLICE,
  LAYER_IMPORT,
  LINK_TARGET,
  PUBLIC_API,
  WILDCARD_EXPORT,
  checkImports,
} from "./imports.ts";

/**
 * Repository file list for a TypeScript kit and a Rust crate that the import rules are checked
 * against.
 * @hime5 wism.test.imports.files
 */
const FILES: readonly string[] = [
  "libs/kit/package.json",
  "libs/kit/README.md",
  "libs/kit/src/app/index.ts",
  "libs/kit/src/features/run-kit/index.ts",
  "libs/kit/src/features/run-kit/model/run.ts",
  "libs/kit/src/features/read-kit/index.ts",
  "libs/kit/src/shared/job/index.ts",
  "libs/kit/src/shared/job/model/job.ts",
  "libs/kit/src/features/run-kit/save.server.ts",
  "libs/kit/src/shared/user/index.ts",
  "libs/kit/src/shared/lib/text.ts",
  "libs/kit/src/shared/config/types.ts",
  "libs/kit/CHANGELOG.md",
  "crates/core/Cargo.toml",
  "crates/core/src/features/sync_notes/mod.rs",
  "crates/core/src/shared/note.rs",
  "crates/core/src/features/read_notes/mod.rs",
];

/**
 * Module layout built from the fixture files with sliced TypeScript, sliced Rust and skill kinds.
 * @hime5 wism.test.imports.layout
 */
const layout = makeLayout([
  verticalSliceArchitecture(),
  verticalSliceArchitecture({ language: "rust" }),
  skill(),
])(FILES);

/** Builds an import graph edge from one file to another, optionally a wildcard re-export. */
const file = (from: string, to: string, wildcard = false): GraphEdge => ({
  from,
  specifier: to,
  target: { type: "file", value: to },
  line: 1,
  column: 1,
  wildcard,
});

/** Builds a Rust import graph edge from a file to a module path. */
const module = (from: string, path: readonly string[]): GraphEdge => ({
  from,
  specifier: Arr.join(path, "::"),
  target: { type: "module", value: path },
  line: 1,
  column: 1,
  wildcard: false,
});

/** Runs the import checks on the given edges against the fixture layout. */
const check = (edges: readonly GraphEdge[]): readonly Finding[] => checkImports(edges)(layout);

/** Lists the rule ids that the import checks report for the given edges. */
const rules = (edges: readonly GraphEdge[]): readonly string[] =>
  pipe(
    check(edges),
    Arr.map(({ rule }) => rule),
  );

test("accepts imports down the layers through public APIs", () => {
  expect(
    rules([
      file("libs/kit/src/app/index.ts", "libs/kit/src/features/run-kit/index.ts"),
      file("libs/kit/src/features/run-kit/model/run.ts", "libs/kit/src/shared/job/index.ts"),
      file("libs/kit/src/features/run-kit/index.ts", "libs/kit/src/features/run-kit/model/run.ts"),
      file("libs/kit/src/app/index.ts", "libs/kit/src/features/run-kit/save.server.ts"),
      file("libs/kit/src/shared/job/model/job.ts", "libs/kit/src/shared/lib/text.ts"),
      file("libs/kit/README.md", "libs/kit/src/app/index.ts"),
      module("crates/core/src/features/sync_notes/mod.rs", ["shared", "note", "Note"]),
    ]),
  ).toStrictEqual([]);
});

test("reports imports against the layers", () => {
  expect(
    rules([
      file("libs/kit/src/shared/job/model/job.ts", "libs/kit/src/features/run-kit/index.ts"),
      file("libs/kit/src/features/run-kit/model/run.ts", "libs/kit/src/features/read-kit/index.ts"),
      file("libs/kit/src/app/index.ts", "libs/kit/src/shared/job/model/job.ts"),
      file("libs/kit/src/shared/job/index.ts", "libs/kit/src/shared/job/model/job.ts", true),
      file("libs/kit/README.md", "libs/kit/docs/missing.md"),
      module("crates/core/src/shared/note.rs", ["features", "sync_notes", "sync"]),
    ]),
  ).toStrictEqual([
    LAYER_IMPORT,
    CROSS_SLICE,
    PUBLIC_API,
    WILDCARD_EXPORT,
    LINK_TARGET,
    LAYER_IMPORT,
  ]);
});

test("lets the app import server files of a slice and reports a reach past a segment entry", () => {
  expect(
    rules([
      file("libs/kit/src/app/index.ts", "libs/kit/src/features/run-kit/save.server.ts"),
      file("libs/kit/src/features/run-kit/model/run.ts", "libs/kit/src/shared/job/@x/user.ts"),
    ]),
  ).toStrictEqual([PUBLIC_API]);
});

test("reports slices of one layer that use each other", () => {
  expect(
    rules([
      file("libs/kit/src/features/read-kit/index.ts", "libs/kit/src/features/run-kit/index.ts"),
    ]),
  ).toStrictEqual([CROSS_SLICE]);
});

test("lets open segments be imported past their entry", () => {
  expect(
    rules([
      file("libs/kit/src/shared/user/index.ts", "libs/kit/src/shared/lib/text.ts"),
      file("libs/kit/src/shared/user/index.ts", "libs/kit/src/shared/config/types.ts"),
    ]),
  ).toStrictEqual([PUBLIC_API]);
});

test("reports wildcard exports only in entry files", () => {
  expect(
    rules([
      file("libs/kit/src/shared/job/index.ts", "libs/kit/src/shared/job/model/job.ts", true),
      file("libs/kit/src/shared/job/model/job.ts", "libs/kit/src/shared/lib/text.ts", true),
    ]),
  ).toStrictEqual([WILDCARD_EXPORT]);
});

test("checks Markdown links against files and directories", () => {
  expect(
    rules([
      file("libs/kit/README.md", "libs/kit/src"),
      file("libs/kit/README.md", "libs/kit/src/shared/job/index.ts"),
      file("libs/kit/README.md", "libs/kit/CHANGELOG.md"),
      file("libs/kit/README.md", "../outside.md"),
    ]),
  ).toStrictEqual([LINK_TARGET]);
});

test("ignores imports that leave the instance", () => {
  expect(
    rules([
      file("libs/kit/src/shared/job/model/job.ts", "crates/core/src/features/sync_notes/mod.rs"),
    ]),
  ).toStrictEqual([]);
});

test("checks Rust paths between slices and layers", () => {
  expect(
    rules([
      module("crates/core/src/features/sync_notes/mod.rs", ["features", "read_notes", "read"]),
      module("crates/core/src/features/sync_notes/mod.rs", ["features", "sync_notes", "inner"]),
      module("crates/core/src/shared/note.rs", ["app", "run"]),
      module("crates/core/src/shared/note.rs", ["std"]),
      module("crates/core/src/shared/note.rs", ["helpers", "run"]),
    ]),
  ).toStrictEqual([CROSS_SLICE, LAYER_IMPORT]);
});

test("reports where the import is written", () => {
  const upward: GraphEdge = {
    ...file("libs/kit/src/shared/job/model/job.ts", "libs/kit/src/app/index.ts"),
    specifier: "#/app/index.ts",
    line: 7,
    column: 21,
  };
  const found = check([upward]);

  expect(
    pipe(
      found,
      Arr.map(({ path, line, column, rule }) => ({ path, line, column, rule })),
    ),
  ).toStrictEqual([
    { path: "libs/kit/src/shared/job/model/job.ts", line: 7, column: 21, rule: LAYER_IMPORT },
  ]);
  expect(
    pipe(
      found,
      Arr.every(({ message }) => Str.includes("#/app/index.ts")(message)),
    ),
  ).toBe(true);
});
