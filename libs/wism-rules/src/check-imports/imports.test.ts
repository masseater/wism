import type { defineRule } from "@r_masseater/wism";
import { Array as Arr, pipe } from "effect";
import { expect, test } from "vite-plus/test";

import { moduleTree } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

import { LINK_TARGET, checkImports } from "./imports.ts";

type GraphEdge = Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["edges"][number];

/** @hime5 wism.test.imports.files */
const FILES: readonly string[] = [
  "libs/kit/package.json",
  "libs/kit/README.md",
  "libs/kit/CHANGELOG.md",
  "libs/kit/src/job/index.ts",
];

/** @hime5 wism.test.imports.layout */
const layout = makeLayout([moduleTree()])(FILES);

const file = (from: string, to: string): GraphEdge => ({
  from,
  specifier: to,
  target: { type: "file", value: to },
  line: 3,
  column: 5,
  wildcard: false,
});

const rules = (edges: readonly GraphEdge[]): readonly string[] =>
  pipe(
    checkImports(edges)(layout),
    Arr.map(({ rule }) => rule),
  );

test("checks Markdown links against files and directories", () => {
  expect(
    rules([
      file("libs/kit/README.md", "libs/kit/src"),
      file("libs/kit/README.md", "libs/kit/src/job/index.ts"),
      file("libs/kit/README.md", "libs/kit/CHANGELOG.md"),
      file("libs/kit/README.md", "../outside.md"),
    ]),
  ).toStrictEqual([LINK_TARGET]);
});

test("leaves imports between scripts to the module checks", () => {
  expect(rules([file("libs/kit/src/job/index.ts", "libs/kit/src/missing.ts")])).toStrictEqual([]);
});

test("reports where the link is written", () => {
  expect(checkImports([file("libs/kit/README.md", "docs/missing.md")])(layout)).toStrictEqual([
    {
      path: "libs/kit/README.md",
      line: 3,
      column: 5,
      rule: LINK_TARGET,
      message: "links to docs/missing.md, where no file is tracked.",
    },
  ]);
});
