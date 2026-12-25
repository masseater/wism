import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, constantFrom, record, uniqueArray } from "fast-check";

import { moduleTree, skill } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";

import { makeLayout } from "./layout.ts";

/** @hime5 wism.test.layout.runs */
const RUNS = 300;

/** @hime5 wism.test.layout.one */
const ONE = 1;

/** @hime5 wism.test.layout.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 wism.test.layout.owners */
const OWNERS = "owners";

/** @hime5 wism.test.layout.existing */
const EXISTING = "existing";

/** @hime5 wism.test.layout.markers */
const MARKERS: Readonly<Record<string, string>> = {
  typescript: "package.json",
  rust: "Cargo.toml",
  skill: "SKILL.md",
};

/** @hime5 wism.test.layout.where */
type Where = "everywhere" | "root" | "libs";

/** @hime5 wism.test.layout.plan */
interface Plan {
  readonly files: readonly string[];
  readonly where: Where;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 wism.test.layout.kinds */
const KINDS: Readonly<Record<Where, () => readonly Kind[]>> = {
  everywhere: () => [moduleTree(), moduleTree({ language: "rust" }), skill()],
  root: () => [
    moduleTree({ paths: ["."] }),
    moduleTree({ paths: ["."], language: "rust" }),
    skill({ paths: ["."] }),
  ],
  libs: () => [
    moduleTree({ paths: ["libs/*"] }),
    moduleTree({ paths: ["libs/*"], language: "rust" }),
    skill({ paths: ["libs/*"] }),
  ],
};

/** @hime5 wism.test.layout.takes-part */
const TAKES_PART: Readonly<Record<Where, (parts: readonly string[]) => boolean>> = {
  everywhere: () => true,
  root: (parts) => Arr.isReadonlyArrayEmpty(parts),
  libs: (parts) => parts.length === ONE + ONE && Option.contains(Arr.head(parts), "libs"),
};

const foldersAbove = (file: string): readonly (readonly string[])[] => {
  const folders: (readonly string[])[] = [];
  let parts: readonly string[] = Arr.dropRight(Str.split(file, "/"), ONE);
  while (Arr.isReadonlyArrayNonEmpty(parts)) {
    folders.push(parts);
    parts = Arr.dropRight(parts, ONE);
  }
  return [...folders, []];
};

const markersIn = ({ files, where }: Plan, folder: readonly string[]): readonly string[] =>
  pipe(
    Rec.values(MARKERS),
    Arr.filter((marker) => Arr.contains(files, Arr.join([...folder, marker], "/"))),
    Arr.filter(() => TAKES_PART[where](folder)),
    Arr.map((marker) => `${marker} in ${Arr.join(folder, "/")}`),
  );

const ownersOf = (plan: Plan, file: string): readonly string[] => {
  for (const folder of foldersAbove(file)) {
    const owners = markersIn(plan, folder);
    if (Arr.isReadonlyArrayNonEmpty(owners)) {
      return owners;
    }
  }
  return [];
};

/** @hime5 wism.test.layout.folders-arbitrary */
const folders = array(constantFrom("libs", "kit", "native"), { maxLength: 3 });

/** @hime5 wism.test.layout.name-arbitrary */
const name = constantFrom(...Rec.values(MARKERS), "index.ts", "kit");

/** @hime5 wism.test.layout.file-arbitrary */
const file = record({ folders, name }).map((written) =>
  Arr.join([...written.folders, written.name], "/"),
);

/** @hime5 wism.test.layout.plan-arbitrary */
const plan = record({
  files: uniqueArray(file, { maxLength: 8 }),
  where: constantFrom<Where[]>("everywhere", "root", "libs"),
});

oracleProperty({
  id: "wism.layout.owners",
  owns: ["src/layout/layout.ts#makeLayout"],
  law: {
    statement:
      "A file belongs to the nearest folder above it that holds the marker file of a kind and matches the paths of that kind, and to every kind that applies to that folder.",
    authority: "libs/wism-rules/skills/lint-structure/SKILL.md, Choose the kinds",
    limits: "Evaluated on up to eight files of up to three folders deep, with the three kinds.",
  },
  histories: { arbitrary: plan, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (written: Plan) =>
    pipe(
      written.files,
      Arr.map((path) => ownersOf(written, path)),
    ),
  driver: ({ files, where }: Plan, observe) => {
    const layout = makeLayout(KINDS[where]())(files);
    const markersOf = (path: string): readonly string[] =>
      pipe(
        layout.owners(path),
        Arr.map(({ kind, dir }) => `${kind.marker} in ${dir}`),
      );
    observe(OWNERS, pipe(files, Arr.map(markersOf)));
  },
  check: (_plan, observations, expected) =>
    differs(OWNERS, "the nearest marker", observedAt(observations, OWNERS), expected) ?? pass,
});

/** @hime5 wism.test.layout.asked */
interface Asked {
  readonly files: readonly string[];
  readonly paths: readonly string[];
}

const isReached = (files: readonly string[], path: string): boolean =>
  path === "" ||
  pipe(
    files,
    Arr.some((listed) => Str.startsWith(`${path}/`)(`${listed}/`)),
  );

/** @hime5 wism.test.layout.asked-path-arbitrary */
const askedPath = folders.map((parts) => Arr.join(parts, "/"));

/** @hime5 wism.test.layout.asked-arbitrary */
const asked = record({
  files: uniqueArray(file, { maxLength: 8 }),
  paths: array(askedPath, { maxLength: 4 }),
});

oracleProperty({
  id: "wism.layout.exists",
  owns: ["src/layout/layout.ts#makeLayout"],
  law: {
    statement:
      "A path exists when it is a listed file, a folder with a listed file below it, or the root of the repository.",
    authority: "libs/wism-rules/skills/lint-structure/SKILL.md, the row of link-target",
    limits: "Evaluated on up to eight files and up to four paths of up to three folders deep.",
  },
  histories: { arbitrary: asked, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: ({ files, paths }: Asked) =>
    pipe(
      paths,
      Arr.map((path) => isReached(files, path)),
    ),
  driver: ({ files, paths }: Asked, observe) => {
    const { exists } = makeLayout([])(files);
    observe(EXISTING, pipe(paths, Arr.map(exists)));
  },
  check: (_asked, observations, expected) =>
    differs(EXISTING, "files and folders", observedAt(observations, EXISTING), expected) ?? pass,
});
