import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, String as Str, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { isPublicEntry } from "./entries.ts";
import { moduleTree, skill } from "./presets.ts";
import type { Kind } from "./types.ts";

/** @hime5 wism.test.entries.runs */
const RUNS = 300;

/** @hime5 wism.test.entries.one */
const ONE = 1;

/** @hime5 wism.test.entries.folder-and-file */
const FOLDER_AND_FILE = 2;

/** @hime5 wism.test.entries.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 wism.test.entries.entries */
const ENTRIES = "entries";

/** @hime5 wism.test.entries.kind-name */
type KindName = "typescript" | "rust" | "library" | "skill";

/** @hime5 wism.test.entries.plan */
interface Plan {
  readonly kind: KindName;
  readonly files: readonly string[];
}

const observedEntries = (observations: readonly Observation[]): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === ENTRIES) {
      return entry.value;
    }
  }
  return { missingCheckpoint: ENTRIES };
};

/** @hime5 wism.test.entries.kinds */
const KINDS: Readonly<Record<KindName, () => Kind>> = {
  typescript: () => moduleTree(),
  rust: () => moduleTree({ language: "rust" }),
  library: () => moduleTree({ dir: "lib" }),
  skill: () => skill(),
};

/** @hime5 wism.test.entries.trees */
const TREES: Readonly<Record<KindName, readonly [string, string]>> = {
  typescript: ["src", "index."],
  rust: ["src", "mod.rs"],
  library: ["lib", "index."],
  skill: ["", ""],
};

const isEntry = (kind: KindName, file: string): boolean => {
  const [tree, entry] = TREES[kind];
  const parts = Str.split(file, "/");
  const [first, , index = ""] = parts;
  if (parts.length === FOLDER_AND_FILE) {
    return first === "bin" || first === tree;
  }
  return parts.length === FOLDER_AND_FILE + ONE && first === tree && Str.startsWith(entry)(index);
};

/** @hime5 wism.test.entries.part-arbitrary */
const part = constantFrom(
  "src",
  "lib",
  "bin",
  "parse",
  "index.ts",
  "index.d.ts",
  "mod.rs",
  "lex.ts",
  "my-index.ts",
);

/** @hime5 wism.test.entries.file-arbitrary */
const file = array(part, { minLength: 1, maxLength: 4 }).map((parts) => Arr.join(parts, "/"));

/** @hime5 wism.test.entries.plan-arbitrary */
const plan = record({
  kind: constantFrom<KindName[]>("typescript", "rust", "library", "skill"),
  files: array(file, { maxLength: 8 }),
});

oracleProperty({
  id: "wism.kind.public-entry",
  owns: ["src/kind/entries.ts#isPublicEntry"],
  law: {
    statement:
      "A public entry is bin/<file>, a file directly in the tree folder, or the index file (index.* in TypeScript, mod.rs in Rust) of a module directly in the tree folder.",
    authority: "libs/wism-rules/skills/lint-structure/references/module-trees.md",
    limits: "Evaluated on up to eight paths of up to four parts, with four kinds.",
  },
  histories: { arbitrary: plan, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: ({ kind, files }: Plan) =>
    pipe(
      files,
      Arr.map((path) => isEntry(kind, path)),
    ),
  driver: ({ kind, files }: Plan, observe) => {
    const isPublic = isPublicEntry(KINDS[kind]());
    observe(ENTRIES, pipe(files, Arr.map(isPublic)));
  },
  check: (_plan, observations, expected) =>
    differs(ENTRIES, "the entries of the kind", observedEntries(observations), expected) ?? pass,
});
