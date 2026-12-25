import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, constantFrom, record, uniqueArray } from "fast-check";

import { moduleTree, skill } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";

import { idlePaths, makeLayout } from "./layout.ts";
import type { Layout } from "./layout.ts";

/** @hime5 wism.test.layout.runs */
const RUNS = 300;

/** @hime5 wism.test.layout.one */
const ONE = 1;

/** @hime5 wism.test.layout.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 wism.test.layout.owners */
const OWNERS = "owners";

/** @hime5 wism.test.layout.idle */
const IDLE = "idle";

/** @hime5 wism.test.layout.questions */
type Question = "kinds" | "trees" | "typescript" | "rust";

/** @hime5 wism.test.layout.asked-markers */
const ASKED: Readonly<Record<Question, readonly string[]>> = {
  kinds: ["package.json", "Cargo.toml", "SKILL.md"],
  trees: ["package.json", "Cargo.toml"],
  typescript: ["package.json"],
  rust: ["Cargo.toml"],
};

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

/** @hime5 wism.test.layout.paths */
const PATHS: Readonly<Record<Where, readonly string[]>> = {
  everywhere: [],
  root: ["."],
  libs: ["libs/*"],
};

/** @hime5 wism.test.layout.kind-names */
const KIND_NAMES: Readonly<Record<string, string>> = {
  "package.json": "module-tree",
  "Cargo.toml": "module-tree",
  "SKILL.md": "skill",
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

const markersIn = (
  { files, where }: Plan,
  question: Question,
  folder: readonly string[],
): readonly string[] =>
  pipe(
    ASKED[question],
    Arr.filter((marker) => Arr.contains(files, Arr.join([...folder, marker], "/"))),
    Arr.filter(() => TAKES_PART[where](folder)),
    Arr.map((marker) => `${marker} in ${Arr.join(folder, "/")}`),
  );

const ownersOf =
  (plan: Plan, question: Question) =>
  (file: string): readonly string[] => {
    for (const folder of foldersAbove(file)) {
      const owners = markersIn(plan, question, folder);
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

type OwnedTree = ReturnType<Layout["trees"]>[number];

const treeMarker = ({ dir, tree }: OwnedTree): string =>
  `${MARKERS[tree.language] ?? ""} in ${dir}`;

/** @hime5 wism.test.layout.answers */
const ANSWERS: Readonly<Record<Question, (layout: Layout) => (path: string) => readonly string[]>> =
  {
    kinds: (layout) => (path) =>
      pipe(
        layout.owners(path),
        Arr.map(({ kind, dir }) => `${kind.marker} in ${dir}`),
      ),
    trees: (layout) => (path) => pipe(layout.trees(path), Arr.map(treeMarker)),
    typescript: (layout) => (path) => pipe(layout.treesIn.typescript(path), Arr.map(treeMarker)),
    rust: (layout) => (path) => pipe(layout.treesIn.rust(path), Arr.map(treeMarker)),
  };

const everyAnswer = (
  files: readonly string[],
  answer: (question: Question) => (path: string) => readonly string[],
): unknown =>
  pipe(
    ASKED,
    Rec.map((_markers, question) => pipe(files, Arr.map(answer(question)))),
  );

oracleProperty({
  id: "wism.layout.owners",
  owns: ["src/layout/layout.ts#makeLayout"],
  law: {
    statement:
      "A file belongs to the nearest folder above it that holds the marker file of a kind and matches the paths of that kind, and to every kind that applies to that folder. Its module tree, and its module tree of one language, are those of the nearest folder with a kind that has such a tree, even when another kind applies to a folder in between.",
    authority: "libs/wism-rules/skills/lint-structure/SKILL.md, Choose the kinds",
    limits: "Evaluated on up to eight files of up to three folders deep, with the three kinds.",
  },
  histories: { arbitrary: plan, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (written: Plan) => everyAnswer(written.files, (question) => ownersOf(written, question)),
  driver: ({ files, where }: Plan, observe) => {
    const layout = makeLayout(KINDS[where]())(files);
    observe(
      OWNERS,
      everyAnswer(files, (question) => ANSWERS[question](layout)),
    );
  },
  check: (_plan, observations, expected) =>
    differs(OWNERS, "the nearest marker", observedAt(observations, OWNERS), expected) ?? pass,
});

const isHeld =
  ({ files, where }: Plan) =>
  (marker: string): boolean =>
    pipe(
      files,
      Arr.map((path) => Str.split(path, "/")),
      Arr.some(
        (parts) =>
          Option.contains(Arr.last(parts), marker) && TAKES_PART[where](Arr.dropRight(parts, ONE)),
      ),
    );

oracleProperty({
  id: "wism.layout.idle-paths",
  owns: ["src/layout/layout.ts#idlePaths"],
  law: {
    statement:
      "Every paths glob of a kind that matches no folder with the marker file of that kind is named once, with the kind and the marker. A kind without paths has none.",
    authority: "libs/wism-rules/skills/lint-structure/SKILL.md, Choose the kinds",
    limits: "Evaluated on up to eight files of up to three folders deep, with the three kinds.",
  },
  histories: { arbitrary: plan, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (written: Plan) =>
    pipe(
      Rec.toEntries(KIND_NAMES),
      Arr.filter(([marker]) => !isHeld(written)(marker)),
      Arr.flatMap(([marker, kind]) =>
        pipe(
          PATHS[written.where],
          Arr.map(
            (path) =>
              `paths "${path}" of the kind ${kind} matches no directory that holds ${marker}`,
          ),
        ),
      ),
    ),
  driver: ({ files, where }: Plan, observe) => {
    observe(IDLE, idlePaths(KINDS[where]())(files));
  },
  check: (_plan, observations, expected) =>
    differs(IDLE, "the paths without a folder", observedAt(observations, IDLE), expected) ?? pass,
});
