import type { defineRule } from "@r_masseater/wism";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, String as Str, pipe } from "effect";
import { array, constant, constantFrom, nat, oneof, record, uniqueArray } from "fast-check";

import { makeLayout } from "#/layout/index.ts";

import { checkImports } from "./imports.ts";

type GraphEdge = Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["edges"][number];

/** @hime5 wism.test.imports.runs */
const RUNS = 300;

/** @hime5 wism.test.imports.one */
const ONE = 1;

/** @hime5 wism.test.imports.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 wism.test.imports.findings */
const FINDINGS = "findings";

/** @hime5 wism.test.imports.plan */
interface Plan {
  readonly files: readonly string[];
  readonly links: readonly GraphEdge[];
}

const observedFindings = (observations: readonly Observation[]): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === FINDINGS) {
      return entry.value;
    }
  }
  return { missingCheckpoint: FINDINGS };
};

const isReached = (files: readonly string[], target: string): boolean =>
  target === "" ||
  pipe(
    files,
    Arr.some((file) => file === target || Str.startsWith(`${target}/`)(file)),
  );

const isMarkdown = (file: string): boolean => Str.endsWith(".md")(Str.toLowerCase(file));

const isReachedBy = (files: readonly string[], { target }: GraphEdge): boolean =>
  target.type === "file" && isReached(files, target.value);

/** @hime5 wism.test.imports.path-arbitrary */
const path = array(constantFrom("docs", "kit", "Docs", "a.md", "b.ts"), {
  minLength: 1,
  maxLength: 3,
}).map((parts) => Arr.join(parts, "/"));

/** @hime5 wism.test.imports.root-arbitrary */
const root = constant("");

/** @hime5 wism.test.imports.link-arbitrary */
const link = record({
  from: constantFrom("README.md", "docs/index.MD", "src/index.ts"),
  target: record({
    type: constantFrom("file" as const),
    value: oneof(path, root),
  }),
  specifier: path,
  line: nat({ max: 9 }),
  column: nat({ max: 9 }),
  wildcard: constantFrom(false),
});

oracleProperty({
  id: "wism.imports.link-target",
  owns: ["src/check-imports/imports.ts#checkImports"],
  law: {
    statement:
      "checkImports reports a link of a Markdown file, where it is written, exactly when its target is neither a listed file nor a folder with a listed file below it, and leaves the imports of other files alone.",
    authority: "libs/wism-rules/skills/lint-structure/SKILL.md, the row of link-target",
    limits: "Evaluated on up to six files of up to three folders deep and up to four links.",
  },
  histories: {
    arbitrary: record({
      files: uniqueArray(path, { maxLength: 6 }),
      links: array(link, { maxLength: 4 }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ files, links }: Plan) =>
    pipe(
      links,
      Arr.filter((edge) => isMarkdown(edge.from) && !isReachedBy(files, edge)),
      Arr.map(({ from, line, column, specifier }) => ({
        path: from,
        line,
        column,
        rule: "link-target",
        message: `links to ${specifier}, where no file is tracked.`,
      })),
    ),
  driver: ({ files, links }: Plan, observe) => {
    observe(FINDINGS, checkImports(links)(makeLayout([])(files)));
  },
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every link without a target", observedFindings(observations), expected) ??
    pass,
});
