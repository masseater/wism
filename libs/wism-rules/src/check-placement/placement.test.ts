import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Order, String as Str, pipe } from "effect";
import { array, constantFrom, record, uniqueArray } from "fast-check";

import { moduleTree, skill } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

import { checkPlacement } from "./placement.ts";

/** @hime5 wism.test.placement.runs */
const RUNS = 300;

/** @hime5 wism.test.placement.one */
const ONE = 1;

/** @hime5 wism.test.placement.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 wism.test.placement.findings */
const FINDINGS = "findings";

/** @hime5 wism.test.placement.home */
const HOME = "libs/home";

/** @hime5 wism.test.placement.layers */
const LAYERS: readonly string[] = [
  "app",
  "processes",
  "pages",
  "widgets",
  "features",
  "entities",
  "shared",
];

/** @hime5 wism.test.placement.kind-name */
type KindName = "typescript" | "rust" | "skill" | "elsewhere";

/** @hime5 wism.test.placement.plan */
interface Plan {
  readonly kind: KindName;
  readonly files: readonly string[];
}

const observedFindings = (observations: readonly Observation[]): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === FINDINGS) {
      return entry.value;
    }
  }
  return { missingCheckpoint: FINDINGS };
};

/** @hime5 wism.test.placement.kinds */
const KINDS: Readonly<Record<KindName, () => Kind>> = {
  typescript: () => moduleTree(),
  rust: () => moduleTree({ language: "rust" }),
  skill: () => skill(),
  elsewhere: () => moduleTree({ dir: "lib" }),
};

/** @hime5 wism.test.placement.markers */
const MARKERS: Readonly<Record<KindName, string>> = {
  typescript: "package.json",
  rust: "Cargo.toml",
  skill: "SKILL.md",
  elsewhere: "package.json",
};

const endsWithOne =
  (endings: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      endings,
      Arr.some((ending) => Str.endsWith(ending)(name)),
    );

/** @hime5 wism.test.placement.is-script */
const isScript = endsWithOne([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

/** @hime5 wism.test.placement.is-root-script */
const isRootScript = endsWithOne([
  ".config.ts",
  ".config.mts",
  ".config.js",
  ".config.mjs",
  ".d.ts",
  ".d.mts",
  ".d.cts",
]);

const staysAtWorkspaceRoot = (name: string): boolean =>
  isRootScript(name) || (Str.startsWith("alchemy.")(name) && Str.endsWith(".ts")(name));

const isIn = (folders: readonly string[], parts: readonly string[]): boolean =>
  parts.length > ONE && Option.exists(Arr.head(parts), (first) => Arr.contains(folders, first));

/** @hime5 wism.test.placement.is-placed */
const IS_PLACED: Readonly<Record<KindName, (parts: readonly string[], name: string) => boolean>> = {
  typescript: (parts, name) =>
    !isScript(name) ||
    isIn(["src", "bin"], parts) ||
    (parts.length === ONE && staysAtWorkspaceRoot(name)),
  rust: (parts, name) =>
    !Str.endsWith(".rs")(name) ||
    isIn(["src", "benches", "tests"], parts) ||
    (parts.length === ONE && name === "build.rs"),
  skill: (parts, name) =>
    isIn(["usecases", "references", "scripts", "assets"], parts) ||
    (parts.length === ONE && name === "SKILL.md"),
  elsewhere: () => true,
};

/** @hime5 wism.test.placement.tree-folders */
const TREE_FOLDERS: Readonly<Record<KindName, string>> = {
  typescript: "src",
  rust: "src",
  skill: "",
  elsewhere: "lib",
};

const layersIn = ({ kind, files }: Plan): readonly string[] =>
  pipe(
    files,
    Arr.map((file) => Str.split(file, "/")),
    Arr.filter(
      ([tree, layer, ...rest]) =>
        tree === TREE_FOLDERS[kind] &&
        Arr.contains(LAYERS, layer) &&
        Arr.isReadonlyArrayNonEmpty(rest),
    ),
    Arr.map(([tree, layer]) => `layered-tree ${HOME}/${tree}/${layer ?? ""}`),
    Arr.dedupe,
  );

const misplacedIn = ({ kind, files }: Plan): readonly string[] =>
  pipe(
    files,
    Arr.filter((file) => {
      const parts = Str.split(file, "/");
      return !IS_PLACED[kind](parts, Arr.lastNonEmpty(parts));
    }),
    Arr.map((file) => `placement ${HOME}/${file}`),
  );

/** @hime5 wism.test.placement.folder-arbitrary */
const folder = constantFrom(
  "src",
  "lib",
  "bin",
  "tests",
  "benches",
  "references",
  "scripts",
  ".storybook",
  "features",
  "shared",
  "parse",
);

/** @hime5 wism.test.placement.name-arbitrary */
const name = constantFrom(
  "index.ts",
  "view.tsx",
  "tool.mjs",
  "vite.config.ts",
  "vite.config.cjs",
  "alchemy.run.ts",
  "env.d.ts",
  "lib.rs",
  "build.rs",
  "notes.txt",
  "shared.ts",
  "config.ts",
);

/** @hime5 wism.test.placement.file-arbitrary */
const file = record({ folders: array(folder, { maxLength: 3 }), name }).map((written) =>
  Arr.join([...written.folders, written.name], "/"),
);

oracleProperty({
  id: "wism.placement.findings",
  owns: [
    "src/check-placement/placement.ts#checkPlacement",
    "src/kind/presets.ts#moduleTree",
    "src/kind/presets.ts#skill",
  ],
  law: {
    statement:
      "checkPlacement reports each file once that sits where the kind of its folder allows nothing, and each folder of a module tree once that is named after a layer and holds a file.",
    authority: "libs/wism-rules/skills/lint-structure/SKILL.md, the table of kinds",
    limits: "Evaluated on one folder of one kind with up to eight files of up to three folders.",
  },
  histories: {
    arbitrary: record({
      kind: constantFrom<KindName[]>("typescript", "rust", "skill", "elsewhere"),
      files: uniqueArray(file, { maxLength: 8 }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: Plan) => Arr.sort([...misplacedIn(plan), ...layersIn(plan)], Order.String),
  driver: ({ kind, files }: Plan, observe) => {
    const listed = pipe(
      Arr.dedupe([MARKERS[kind], ...files]),
      Arr.map((path) => `${HOME}/${path}`),
    );
    const layout = makeLayout([KINDS[kind]()])(listed);
    const found = pipe(
      checkPlacement(layout),
      Arr.map(({ rule, path }) => `${rule} ${path}`),
    );
    observe(FINDINGS, Arr.sort(found, Order.String));
  },
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "files out of place", observedFindings(observations), expected) ?? pass,
});
