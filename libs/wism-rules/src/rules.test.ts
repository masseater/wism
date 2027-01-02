import type { defineRule } from "@r_masseater/wism";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { array, boolean, constantFrom, nat, record, uniqueArray } from "fast-check";
import type { Arbitrary } from "fast-check";

import { isPublicEntry, moduleTree, skill, structure } from "./index.ts";
import { AT_START, SAYS } from "./rules.test.fixture.ts";
import type { Found } from "./rules.test.fixture.ts";

type Kind = ReturnType<typeof moduleTree>;

type TreeDirectory = NonNullable<Kind["tree"]>["dir"];

type Settings = ReturnType<typeof structure>;

type Plugin = NonNullable<Settings["plugins"]>[string];

type Rule = ReturnType<typeof defineRule>;

type RuleContext = Parameters<Rule["check"]>[0];

type Report = Parameters<RuleContext["report"]>[0];

type Edge = RuleContext["edges"][number];

/** @hime5 wism-rules.test.rules.repository */
interface Repository {
  readonly files: readonly string[];
  readonly edges?: readonly Edge[];
}

/** @hime5 wism-rules.test.rules.seed */
const SEED = 1;

/** @hime5 wism-rules.test.rules.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [SEED];

/** @hime5 wism-rules.test.rules.reported */
const REPORTED = "reported";

/** @hime5 wism-rules.test.rules.findings */
const FINDINGS = "findings";

/** @hime5 wism-rules.test.rules.by-position */
const ByPosition = Order.combineAll([
  Order.mapInput(Order.String, ({ file }: Found) => file),
  Order.mapInput(Order.Number, ({ line }: Found) => line),
  Order.mapInput(Order.Number, ({ column }: Found) => column),
  Order.mapInput(Order.String, ({ rule }: Found) => rule),
  Order.mapInput(Order.String, ({ message }: Found) => message),
]);

const inOrder = (found: readonly Found[]): readonly Found[] => Arr.sort(found, ByPosition);

const reportedState = (_plan: unknown, _trace: unknown, expected: unknown): readonly string[] => {
  if (Arr.isArray(expected) && Arr.isReadonlyArrayNonEmpty(expected)) {
    return [REPORTED];
  }
  return [];
};

const rulesOf = (plugin: Plugin): readonly (readonly [string, Rule])[] => {
  if ("rules" in plugin) {
    return Rec.toEntries(plugin.rules);
  }
  return [];
};

const unread = (): never => {
  throw new Error("a structure rule takes no options");
};

const foundOf =
  (rule: string) =>
  ({ file, line = AT_START.line, column = AT_START.column, message }: Report): Found => ({
    rule,
    file,
    line,
    column,
    message,
  });

const runRule =
  (graph: Omit<RuleContext, "options" | "report">) =>
  ([name, rule]: readonly [string, Rule]): Effect.Effect<readonly Found[], string> =>
    Effect.suspend(() => {
      const found: Found[] = [];
      const checked = rule.check({
        ...graph,
        get options() {
          return unread();
        },
        report: (report) => {
          found.push(foundOf(name)(report));
        },
      });
      if (Effect.isEffect(checked)) {
        return Effect.as(checked, found);
      }
      return Effect.succeed(found);
    });

const lint =
  ({ plugins = {}, settings = {} }: Settings) =>
  ({ files, edges = [] }: Repository): Effect.Effect<readonly Found[], string> =>
    pipe(
      Rec.values(plugins),
      Arr.flatMap(rulesOf),
      Effect.forEach(
        runRule({
          root: "/repository",
          files,
          edges: [...edges],
          exports: {},
          tests: [],
          settings,
        }),
        { concurrency: 1 },
      ),
      Effect.map((found) => inOrder(Arr.flatten(found))),
    );

const observing =
  (observe: (checkpoint: string, value: unknown) => void) =>
  (found: Effect.Effect<unknown>): Promise<void> =>
    found.pipe(
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(FINDINGS, value);
        }),
      ),
      Effect.runPromise,
    );

const observedFindings = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.findFirst(({ checkpoint }) => checkpoint === FINDINGS),
    Option.match({
      onNone: (): unknown => ({ missingCheckpoint: FINDINGS }),
      onSome: ({ value }) => value,
    }),
  );

/** @hime5 wism-rules.test.rules.runs */
const RUNS = 300;

/** @hime5 wism-rules.test.rules.index-files */
const INDEX_FILES: readonly string[] = [
  "index.ts",
  "index.tsx",
  "index.js",
  "index.d.ts",
  "index.server.ts",
  "index.client.tsx",
];

const joined = (...parts: readonly string[]): string =>
  pipe(parts, Arr.filter(Str.isNonEmpty), Arr.join("/"));

/** @hime5 wism-rules.test.placement.authority */
const AUTHORITY = "libs/wism-rules/skills/lint-structure/SKILL.md, Choose the kinds";

/** @hime5 wism-rules.test.placement.limits */
const LIMITS =
  "Evaluated on up to six marker files and eight other files below five nested directories, with the three official kinds and one written by hand.";

/** @hime5 wism-rules.test.placement.kind-name */
type KindName = "workspace" | "crate" | "skill" | "action";

/** @hime5 wism-rules.test.placement.choice */
type Choice = "everywhere" | "whole" | "root" | "libs";

/** @hime5 wism-rules.test.placement.written */
interface Written {
  readonly choice: Choice;
  readonly markers: readonly { readonly home: string; readonly kind: KindName }[];
  readonly others: readonly {
    readonly home: string;
    readonly directories: readonly string[];
    readonly name: string;
  }[];
}

/** @hime5 wism-rules.test.placement.plan */
interface Plan {
  readonly choice: Choice;
  readonly files: readonly string[];
}

/** @hime5 wism-rules.test.placement.kind-model */
interface KindModel {
  readonly name: string;
  readonly message: string;
  readonly covers: (name: string) => boolean;
  readonly isPlaced: (directories: readonly string[], name: string) => boolean;
}

/** @hime5 wism-rules.test.placement.home */
interface Home {
  readonly dir: string;
  readonly kind: KindName;
}

/** @hime5 wism-rules.test.placement.markers */
const MARKERS: Readonly<Record<KindName, string>> = {
  workspace: "package.json",
  crate: "Cargo.toml",
  skill: "SKILL.md",
  action: "action.yml",
};

/** @hime5 wism-rules.test.placement.kind-names */
const KIND_NAMES: readonly KindName[] = ["workspace", "crate", "skill", "action"];

/** @hime5 wism-rules.test.placement.trees */
const TREES: readonly KindName[] = ["workspace", "crate"];

/** @hime5 wism-rules.test.placement.layers */
const LAYERS: readonly string[] = [
  "app",
  "processes",
  "pages",
  "widgets",
  "features",
  "entities",
  "shared",
  "utils",
  "types",
  "helpers",
  "lib",
  "model",
];

const endsWithAny =
  (endings: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      endings,
      Arr.some((ending) => Str.endsWith(ending)(name)),
    );

const isScript = endsWithAny([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

const isRust = Str.endsWith(".rs");

const isConfig = endsWithAny([".config.ts", ".config.mts", ".config.js", ".config.mjs"]);

const isDeclaration = endsWithAny([".d.ts", ".d.mts", ".d.cts"]);

const isAlchemy = (name: string): boolean =>
  Str.startsWith("alchemy.")(name) && Str.endsWith(".ts")(name);

const isBelow = (allowed: readonly string[], directories: readonly string[]): boolean =>
  Option.exists(Arr.head(directories), (first) => Arr.contains(allowed, first));

/** @hime5 wism-rules.test.placement.kind-models */
const KIND_MODELS: Readonly<Record<KindName, KindModel>> = {
  workspace: {
    name: "module-tree",
    message: SAYS.script,
    covers: isScript,
    isPlaced: (directories, name) =>
      isBelow(["src", "bin"], directories) ||
      (Arr.isReadonlyArrayEmpty(directories) &&
        (name === "plugin.ts" || isConfig(name) || isDeclaration(name) || isAlchemy(name))),
  },
  crate: {
    name: "module-tree",
    message: SAYS.rust,
    covers: isRust,
    isPlaced: (directories, name) =>
      isBelow(["src", "benches", "tests"], directories) ||
      (Arr.isReadonlyArrayEmpty(directories) && name === "build.rs"),
  },
  skill: {
    name: "skill",
    message: SAYS.skill,
    covers: () => true,
    isPlaced: (directories, name) =>
      isBelow(["usecases", "references", "scripts", "assets", "evals"], directories) ||
      (Arr.isReadonlyArrayEmpty(directories) && name === "SKILL.md"),
  },
  action: {
    name: "action",
    message: 'sits where the kind "action" does not allow it.',
    covers: Str.endsWith(".ts"),
    isPlaced: (directories) => Arr.isReadonlyArrayEmpty(directories),
  },
};

/** @hime5 wism-rules.test.placement.hand-written */
const HAND_WRITTEN: Kind = {
  name: "action",
  marker: MARKERS.action,
  placements: [{ files: ["**/*.ts"], allow: ["*.ts"] }],
};

const kindsAt = (dir: TreeDirectory): readonly Kind[] => [
  moduleTree({ dir }),
  moduleTree({ dir, language: "rust" }),
  skill(),
  HAND_WRITTEN,
];

/** @hime5 wism-rules.test.placement.below-root */
const BELOW_ROOT: readonly string[] = [
  "libs/home",
  "libs/home/src/inner",
  "libs/home/skills/greet",
  "libs/tool",
];

/** @hime5 wism-rules.test.placement.homes */
const HOMES: readonly string[] = ["", ...BELOW_ROOT];

/** @hime5 wism-rules.test.placement.kinds */
const KINDS: Readonly<Record<Choice, readonly Kind[]>> = {
  everywhere: kindsAt("src"),
  whole: kindsAt(""),
  root: [moduleTree({ paths: ["."] })],
  libs: [moduleTree({ paths: ["libs/*"] }), skill({ paths: ["libs/*", "."] })],
};

/** @hime5 wism-rules.test.placement.chosen */
const CHOSEN: Readonly<Record<Choice, Partial<Record<KindName, readonly string[]>>>> = {
  everywhere: { workspace: HOMES, crate: HOMES, skill: HOMES, action: HOMES },
  whole: { workspace: HOMES, crate: HOMES, skill: HOMES, action: HOMES },
  root: { workspace: [""] },
  libs: { workspace: ["libs/home", "libs/tool"], skill: ["libs/home", "libs/tool", ""] },
};
/** @hime5 wism-rules.test.placement.written-glob */
interface WrittenGlob {
  readonly kind: KindName;
  readonly glob: string;
  readonly homes: readonly string[];
}

/** @hime5 wism-rules.test.placement.globs */
const GLOBS: Readonly<Record<Choice, readonly WrittenGlob[]>> = {
  everywhere: [],
  whole: [],
  root: [{ kind: "workspace", glob: ".", homes: [""] }],
  libs: [
    { kind: "workspace", glob: "libs/*", homes: ["libs/home", "libs/tool"] },
    { kind: "skill", glob: "libs/*", homes: ["libs/home", "libs/tool"] },
    { kind: "skill", glob: ".", homes: [""] },
  ],
};

const isMarked = (files: readonly string[], kind: KindName): ((home: string) => boolean) => {
  const marked = (home: string): string => joined(home, MARKERS[kind]);
  return (home) => Arr.contains(files, marked(home));
};

const homesWith = ({ choice, files }: Plan, kind: KindName): readonly string[] =>
  pipe(CHOSEN[choice][kind] ?? [], Arr.filter(isMarked(files, kind)));

const isAbove = (dir: string, file: string): boolean =>
  dir === "" || Str.startsWith(`${dir}/`)(file);

/** @hime5 wism-rules.test.placement.innermost-first */
const InnermostFirst = Order.flip(Order.mapInput(Order.Number, Str.length));

const markedAt =
  (plan: Plan, kinds: readonly KindName[]) =>
  (dir: string): readonly Home[] =>
    pipe(
      kinds,
      Arr.filter((kind) => pipe(homesWith(plan, kind), Arr.contains(dir))),
      Arr.map((kind) => ({ dir, kind })),
    );

const nearest =
  (plan: Plan, kinds: readonly KindName[]) =>
  (file: string): readonly Home[] =>
    pipe(
      HOMES,
      Arr.filter((dir) => isAbove(dir, file)),
      Arr.sortBy(InnermostFirst),
      Arr.map(markedAt(plan, kinds)),
      Arr.findFirst(Arr.isReadonlyArrayNonEmpty),
      Option.getOrElse((): readonly Home[] => []),
    );

const innerOf = (dir: string, file: string): string => {
  if (dir === "") {
    return file;
  }
  return Str.slice(`${dir}/`.length)(file);
};

const splitBelow = (dir: string, file: string): readonly [readonly string[], string] => {
  const parts = Str.split(innerOf(dir, file), "/");
  return [Arr.initNonEmpty(parts), Arr.lastNonEmpty(parts)];
};

const hasPlacement = ({ choice }: Plan, kind: KindName): boolean =>
  choice !== "whole" || !Arr.contains(TREES, kind);

const coveredBy = (plan: Plan, file: string): readonly Home[] =>
  pipe(
    nearest(plan, KIND_NAMES)(file),
    Arr.filter(({ dir, kind }) => {
      const [, name] = splitBelow(dir, file);
      return hasPlacement(plan, kind) && KIND_MODELS[kind].covers(name);
    }),
  );

const misplacedIn = (plan: Plan): readonly Found[] =>
  pipe(
    plan.files,
    Arr.flatMap((file) =>
      pipe(
        coveredBy(plan, file),
        Arr.filter(({ dir, kind }) => !KIND_MODELS[kind].isPlaced(...splitBelow(dir, file))),
        Arr.map(({ kind }) => ({
          ...AT_START,
          rule: "placement",
          file,
          message: KIND_MODELS[kind].message,
        })),
      ),
    ),
  );

const treeIn = ({ choice }: Plan, dir: string): string => {
  if (choice === "whole") {
    return dir;
  }
  return joined(dir, "src");
};

const layersIn = (plan: Plan): readonly Found[] =>
  pipe(
    plan.files,
    Arr.flatMap((file) =>
      pipe(
        nearest(plan, TREES)(file),
        Arr.map(({ dir }) => treeIn(plan, dir)),
        Arr.filter((tree) => isAbove(tree, file)),
        Arr.flatMap((tree) => {
          const [[layer]] = splitBelow(tree, file);
          if (Arr.contains(LAYERS, layer)) {
            return [
              {
                ...AT_START,
                rule: "layered-tree",
                file,
                message: `sits in ${joined(tree, layer ?? "")}, ${SAYS.noLayers}`,
              },
            ];
          }
          return [];
        }),
      ),
    ),
    Arr.dedupe,
  );

const isInTree = (plan: Plan, file: string): boolean => {
  if (isScript(file)) {
    return Arr.isReadonlyArrayNonEmpty(nearest(plan, ["workspace"])(file));
  }
  return Arr.isReadonlyArrayNonEmpty(nearest(plan, ["crate"])(file));
};

const outsideIn = (plan: Plan): readonly Found[] =>
  pipe(
    plan.files,
    Arr.filter((file) => isScript(file) || isRust(file)),
    Arr.filter((file) => Str.includes("/")(file) || !isConfig(file)),
    Arr.filter((file) => Arr.isReadonlyArrayEmpty(coveredBy(plan, file))),
    Arr.filter((file) => !isInTree(plan, file)),
    Arr.map((file) => ({ ...AT_START, rule: "outside-kinds", file, message: SAYS.outside })),
  );

const unmatchedIn = ({ choice, files }: Plan): readonly string[] =>
  pipe(
    GLOBS[choice],
    Arr.filter(({ kind, homes }) => !pipe(homes, Arr.some(isMarked(files, kind)))),
    Arr.map(
      ({ kind, glob }) =>
        `paths "${glob}" of the kind ${KIND_MODELS[kind].name} matches no directory that holds ${MARKERS[kind]}`,
    ),
  );

const planOf = ({ choice, markers, others }: Written): Plan => {
  const marked = pipe(
    markers,
    Arr.map(({ home, kind }) => joined(home, MARKERS[kind])),
  );
  return {
    choice,
    files: pipe(
      others,
      Arr.map(({ home, directories, name }) => joined(home, ...directories, name)),
      Arr.appendAll(marked),
      Arr.dedupe,
    ),
  };
};

/** @hime5 wism-rules.test.placement.directory-arbitrary */
const directory = constantFrom(
  "src",
  "src",
  "lib",
  "bin",
  "tests",
  "benches",
  "references",
  "scripts",
  "evals",
  ".storybook",
  "features",
  "shared",
  "utils",
  "model",
  "parse",
);

/** @hime5 wism-rules.test.placement.name-arbitrary */
const fileName = constantFrom(
  "index.ts",
  "view.tsx",
  "tool.mjs",
  "tool.mts",
  "tool.cts",
  "tool.js",
  "tool.jsx",
  "vite.config.ts",
  "vite.config.mjs",
  "vite.config.cjs",
  "alchemy.run.ts",
  "alchemy.dev.ts",
  "env.d.ts",
  "env.d.mts",
  "lib.rs",
  "build.rs",
  "notes.txt",
  "shared",
  "shared.ts",
  "plugin.ts",
  "config.ts",
  "my-package.json",
);

/** @hime5 wism-rules.test.placement.home-arbitrary */
const home = constantFrom(...HOMES);

/** @hime5 wism-rules.test.placement.marked-arbitrary */
const marked = record({ home, kind: constantFrom(...KIND_NAMES) });

/** @hime5 wism-rules.test.placement.directories-arbitrary */
const directories = array(directory, { maxLength: 3 });

/** @hime5 wism-rules.test.placement.written-arbitrary */
const writtenTree = record({
  choice: constantFrom<Choice[]>("everywhere", "whole", "root", "libs"),
  markers: uniqueArray(marked, {
    selector: ({ home: dir, kind }) => joined(dir, MARKERS[kind]),
    maxLength: 6,
  }),
  others: array(record({ home, directories, name: fileName }), { maxLength: 8 }),
});

const run = ({ choice, files }: Plan): Effect.Effect<readonly Found[], string> => {
  const settings = structure({ kinds: KINDS[choice] });
  return lint(settings)({ files });
};

const reportsOf =
  (rule: string) =>
  (plan: Plan): Effect.Effect<readonly Found[]> =>
    run(plan).pipe(
      Effect.map(Arr.filter((found) => found.rule === rule)),
      Effect.orElseSucceed(() => []),
    );

const unmatchedOf = (plan: Plan): Effect.Effect<readonly string[]> =>
  run(plan).pipe(
    Effect.match({
      onFailure: (reason): readonly string[] => Str.split(reason, "\n"),
      onSuccess: () => [],
    }),
  );

const whenMatched =
  (found: (plan: Plan) => readonly Found[]) =>
  (plan: Plan): readonly Found[] =>
    Arr.match(unmatchedIn(plan), {
      onEmpty: () => inOrder(found(plan)),
      onNonEmpty: () => [],
    });

const misplacedScript = (): Written => ({
  choice: "everywhere",
  markers: [{ home: "libs/home", kind: "workspace" }],
  others: [{ home: "libs/home", directories: ["scripts"], name: "tool.mjs" }],
});

const twoFilesOfLayer = (): Written => ({
  choice: "everywhere",
  markers: [{ home: "libs/home", kind: "workspace" }],
  others: [
    { home: "libs/home", directories: ["src", "features"], name: "index.ts" },
    { home: "libs/home", directories: ["src", "features", "parse"], name: "index.ts" },
    { home: "libs/home", directories: ["src"], name: "shared" },
  ],
});

const layerOfTwoTrees = (): Written => ({
  choice: "everywhere",
  markers: [
    { home: "libs/home", kind: "workspace" },
    { home: "libs/home", kind: "crate" },
  ],
  others: [{ home: "libs/home", directories: ["src", "features"], name: "index.ts" }],
});

const looseScript = (): Written => ({
  choice: "everywhere",
  markers: [{ home: "libs/home", kind: "workspace" }],
  others: [{ home: "", directories: ["scripts"], name: "index.ts" }],
});

const noWorkspace = (): Written => ({
  choice: "libs",
  markers: [{ home: "", kind: "workspace" }],
  others: [],
});

oracleProperty({
  id: "wism-rules.placement.misplaced",
  owns: [
    "src/check-placement/placement.ts#checkPlacement",
    "src/kind/official.ts#moduleTree",
    "src/kind/official.ts#skill",
  ],
  law: {
    statement:
      "A file is reported once for each kind of the nearest directory above it with a marker file, when a placement of that kind covers the file and does not allow it there.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: writtenTree,
    constructed: [{ name: "a script beside src", enters: [REPORTED], build: misplacedScript }],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: planOf,
  model: whenMatched(misplacedIn),
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(reportsOf("placement")(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "files out of place", observedFindings(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism-rules.placement.layers",
  owns: ["src/check-placement/placement.ts#checkPlacement"],
  law: {
    statement:
      "Every file inside a directory that sits directly in the module tree of the nearest workspace or crate and is named after a layer is reported once, with that directory.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: writtenTree,
    constructed: [
      {
        name: "a layer with two files, beside a file named like one",
        enters: [REPORTED],
        build: twoFilesOfLayer,
      },
      { name: "a layer of a workspace and a crate", enters: [REPORTED], build: layerOfTwoTrees },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: planOf,
  model: whenMatched(layersIn),
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(reportsOf("layered-tree")(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "the layers", observedFindings(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism-rules.placement.outside-kinds",
  owns: ["src/check-placement/placement.ts#checkPlacement", "src/layout/layout.ts#makeLayout"],
  law: {
    statement:
      "A TypeScript, JavaScript or Rust file is reported once when no placement of the kinds of its nearest marked directory covers it and no directory above it has a module tree of its language, except a config file at the root of the repository.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: writtenTree,
    constructed: [{ name: "a script of no workspace", enters: [REPORTED], build: looseScript }],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: planOf,
  model: whenMatched(outsideIn),
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(reportsOf("outside-kinds")(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "the uncovered files", observedFindings(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism-rules.placement.unmatched-paths",
  owns: ["src/layout/layout.ts#makeLayout"],
  law: {
    statement:
      "The run fails exactly when a glob in the paths of a kind matches no directory with the marker file of that kind, and the failure names every such glob on a line of its own.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: writtenTree,
    constructed: [{ name: "no workspace at the paths", enters: [REPORTED], build: noWorkspace }],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: planOf,
  model: unmatchedIn,
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(unmatchedOf(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "the paths without a directory", observedFindings(observations), expected) ??
    pass,
});

/** @hime5 wism-rules.test.modules.language */
type Language = "typescript" | "rust";

/** @hime5 wism-rules.test.modules.written-file */
interface WrittenFile {
  readonly place: string;
  readonly folders: readonly string[];
  readonly name: string;
}

/** @hime5 wism-rules.test.modules.written-link */
interface WrittenLink {
  readonly from: number;
  readonly to: number;
  readonly wildcard: boolean;
  readonly listed: boolean;
}

/** @hime5 wism-rules.test.modules.written */
interface WrittenImports {
  readonly dir: TreeDirectory;
  readonly files: readonly WrittenFile[];
  readonly links: readonly WrittenLink[];
}

/** @hime5 wism-rules.test.modules.plan */
interface ImportPlan {
  readonly language: Language;
  readonly dir: TreeDirectory;
  readonly files: readonly string[];
  readonly edges: readonly Edge[];
}

/** @hime5 wism-rules.test.modules.held */
interface Held {
  readonly folders: readonly string[];
  readonly leaf: string;
  readonly inTree: boolean;
}

/** @hime5 wism-rules.test.modules.spot */
interface Spot extends Held {
  readonly tree: string;
}

/** @hime5 wism-rules.test.modules.reached */
interface Reached {
  readonly edge: Edge;
  readonly from: Spot;
  readonly to: Spot;
}

/** @hime5 wism-rules.test.modules.arrow */
interface Arrow {
  readonly source: string;
  readonly target: string;
}

/** @hime5 wism-rules.test.modules.step */
interface Step extends Arrow {
  readonly edge: Edge;
  readonly group: string;
}

/** @hime5 wism-rules.test.modules.workspaces */
const WORKSPACES: readonly string[] = ["libs/kit/src/inner", "libs/kit", "libs/tool"];

/** @hime5 wism-rules.test.modules.markers */
const TREE_MARKERS: Readonly<Record<Language, string>> = {
  typescript: "package.json",
  rust: "Cargo.toml",
};

/** @hime5 wism-rules.test.modules.kinds */
const TREE_KINDS: Readonly<Record<Language, (dir: TreeDirectory) => readonly Kind[]>> = {
  typescript: (dir) => [moduleTree({ dir }), moduleTree({ language: "rust" }), skill()],
  rust: (dir) => [moduleTree({ dir, language: "rust" }), moduleTree(), skill()],
};

/** @hime5 wism-rules.test.modules.between */
const BETWEEN: Readonly<Record<Language, readonly string[]>> = {
  typescript: ["libs/kit/src/native/Cargo.toml", "libs/kit/skills/greet/SKILL.md"],
  rust: ["libs/kit/src/native/package.json", "libs/kit/src/parse/SKILL.md"],
};

/** @hime5 wism-rules.test.modules.dirs */
const DIRS: Readonly<Record<Language, readonly TreeDirectory[]>> = {
  typescript: ["src", "src", "src", ""],
  rust: ["src"],
};

/** @hime5 wism-rules.test.modules.names */
const NAMES: Readonly<Record<Language, readonly string[]>> = {
  typescript: [
    "index.ts",
    "index.tsx",
    "index.d.ts",
    "index.server.ts",
    "index.test.ts",
    "read.ts",
    "run.ts",
    "data.json",
  ],
  rust: ["lib.rs", "mod.rs", "read.rs", "run.rs"],
};

const writtenPathOf = ({ place, folders, name }: WrittenFile): string =>
  joined(place, ...folders, name);

/** @hime5 wism-rules.test.modules.link-arbitrary */
const link = record({
  from: nat({ max: 9 }),
  to: nat({ max: 9 }),
  wildcard: boolean(),
  listed: constantFrom(true, true, true, false),
});

/** @hime5 wism-rules.test.modules.folders-arbitrary */
const folders = array(constantFrom("parse", "parse", "lex", "lex", "bindings"), {
  maxLength: 3,
  size: "small",
});

/** @hime5 wism-rules.test.modules.place-arbitrary */
const place = constantFrom(
  "libs/kit/src",
  "libs/kit/src",
  "libs/kit/src",
  "libs/kit/src",
  "libs/kit/src",
  "libs/kit/src",
  "libs/kit/src/inner/src",
  "libs/kit/src/bin",
  "libs/kit/src/native",
  "libs/kit/skills/greet/scripts",
  "libs/kit/bin",
  "libs/kit",
  "libs/tool/src",
  "scripts",
);

const historiesOf = (language: Language): Arbitrary<WrittenImports> => {
  const name = constantFrom(...NAMES[language]);
  const file = record({ place, folders, name });
  return record({
    dir: constantFrom(...DIRS[language]),
    files: uniqueArray(file, { selector: writtenPathOf, minLength: 1, maxLength: 10 }),
    links: array(link, { maxLength: 20, size: "medium" }),
  });
};

const parentOf = (names: readonly string[]): readonly string[] =>
  pipe(
    Arr.init(names),
    Option.getOrElse(() => []),
  );

/** @hime5 wism-rules.test.modules.held-by-language */
const HELD: Readonly<Record<Language, (parts: readonly string[]) => Held>> = {
  typescript: (parts) => ({
    folders: parentOf(parts),
    leaf: pipe(
      Arr.last(parts),
      Option.filter((name) => !Arr.contains(INDEX_FILES, name)),
      Option.getOrElse(() => ""),
    ),
    inTree: true,
  }),
  rust: (parts) => ({
    folders: pipe(
      parts,
      Arr.map((part) => Str.replace(part, ".rs", "")),
      Arr.filter((part) => part !== "lib" && part !== "mod"),
    ),
    leaf: "",
    inTree: !Option.contains(Arr.head(parts), "bin"),
  }),
};

/** @hime5 wism-rules.test.modules.outside */
const OUTSIDE: Held = { folders: [], leaf: "", inTree: false };

const spotOf = (
  { language, dir }: Pick<ImportPlan, "language" | "dir">,
  path: string,
): Option.Option<Spot> =>
  pipe(
    WORKSPACES,
    Arr.findFirst((workspace) => Str.startsWith(`${workspace}/`)(path)),
    Option.map((workspace) => {
      const tree = joined(workspace, dir);
      if (!Str.startsWith(`${tree}/`)(path)) {
        return { tree, ...OUTSIDE };
      }
      const inner = Str.slice(`${tree}/`.length)(path);
      return { tree, ...HELD[language](Str.split(inner, "/")) };
    }),
  );

/** @hime5 wism-rules.test.modules.ends */
interface Ends {
  readonly from: Option.Option<Spot>;
  readonly to: Option.Option<Spot>;
  readonly file: string;
  readonly listed: boolean;
}

const foldersOf = Option.match({
  onNone: () => [],
  onSome: (spot: Spot) => spot.folders,
});

/** @hime5 wism-rules.test.modules.targets */
const TARGETS: Readonly<Record<Language, (ends: Ends) => Edge["target"]>> = {
  typescript: ({ file, listed }) => {
    if (listed) {
      return { type: "file", value: file };
    }
    return { type: "file", value: `${file}.unlisted.ts` };
  },
  rust: ({ from, to, file, listed }) => {
    const target = {
      type: "module",
      crate: "libs/kit/src/lib.rs",
      from: foldersOf(from),
      module: foldersOf(to),
      item: ["Kit"],
    } as const;
    if (listed) {
      return { ...target, file };
    }
    return target;
  },
};

/** @hime5 wism-rules.test.modules.named */
const NAMED: Edge["names"] = [{ name: "*" }, { name: "kit", as: "kit" }];

/** @hime5 wism-rules.test.modules.named-all */
const NAMED_ALL: readonly Edge["names"][] = [[{ name: "*", as: "*" }], [{ name: "*", as: "kit" }]];

const namesOf = (wildcard: boolean, index: number): Edge["names"] => {
  if (wildcard) {
    return NAMED_ALL[index % NAMED_ALL.length] ?? [];
  }
  return NAMED;
};

const isWildcard = ({ names }: Edge): boolean => names !== NAMED;

const importPlanOf =
  (language: Language) =>
  ({ dir, files, links }: WrittenImports): ImportPlan => {
    const paths = pipe(files, Arr.map(writtenPathOf));
    const at = (index: number): string => paths[index % paths.length] ?? "";
    const spotAt = (index: number): Option.Option<Spot> => spotOf({ language, dir }, at(index));
    return {
      language,
      dir,
      files: paths,
      edges: pipe(
        links,
        Arr.map(({ from, to, wildcard, listed }, index) => ({
          from: at(from),
          specifier: `./${String(to)}`,
          target: TARGETS[language]({
            from: spotAt(from),
            to: spotAt(to),
            file: at(to),
            listed,
          }),
          line: index + AT_START.line,
          column: 1,
          names: namesOf(wildcard, index),
          isTest: false,
        })),
      ),
    };
  };

const fileOf = ({ target }: Edge): string => {
  if (target.type === "file") {
    return target.value;
  }
  return target.file ?? "";
};

/** @hime5 wism-rules.test.modules.code */
const CODE: readonly string[] = [".ts", ".tsx", ".rs"];

const isCode = (path: string): boolean =>
  pipe(
    CODE,
    Arr.some((ending) => Str.endsWith(ending)(path)),
  );

const endsOf = (plan: ImportPlan, edge: Edge): Option.Option<Omit<Reached, "edge">> =>
  Option.all({ from: spotOf(plan, edge.from), to: spotOf(plan, fileOf(edge)) });

const reachedIn = (plan: ImportPlan): readonly Reached[] =>
  pipe(
    plan.edges,
    Arr.filter((edge) => Arr.contains(plan.files, fileOf(edge)) && isCode(fileOf(edge))),
    Arr.flatMap((edge) =>
      pipe(
        endsOf(plan, edge),
        Option.filter(({ from, to }) => from.tree === to.tree && to.inTree),
        Option.filter(({ from }) => plan.language === "typescript" || from.inTree),
        Option.map(({ from, to }) => ({ edge, from, to })),
        Option.toArray,
      ),
    ),
  );

const around = ({ folders: names }: Held): readonly string[] =>
  Arr.scan(names, "", (above, name) => joined(above, name));

const stepOf = ({ edge, from, to }: Reached): Option.Option<Step> => {
  const both = pipe(
    around(from),
    Arr.filter((folder) => Arr.contains(around(to), folder)),
  );
  const shared = Num.decrement(both.length);
  const source = from.folders[shared] ?? from.leaf;
  const target = to.folders[shared] ?? to.leaf;
  const group = joined(from.tree, ...Arr.take(from.folders, shared));
  return Option.liftPredicate(
    { edge, group, source, target },
    () => from.inTree && source !== "" && target !== "" && source !== target,
  );
};

const arrowOf = ({ source, target }: Arrow): Arrow => ({ source, target });

const isSameArrow = (one: Arrow, other: Arrow): boolean =>
  one.source === other.source && one.target === other.target;

const further =
  (steps: readonly Step[]) =>
  ({ source, target }: Arrow): readonly Arrow[] =>
    pipe(
      steps,
      Arr.filter((step) => step.source === target),
      Arr.map((step) => ({ source, target: step.target })),
    );

const closureOf = (steps: readonly Step[]): readonly Arrow[] => {
  const grown = (known: readonly Arrow[]): readonly Arrow[] => {
    const longer = pipe(known, Arr.flatMap(further(steps)));
    const all = Arr.dedupeWith([...known, ...longer], isSameArrow);
    if (all.length === known.length) {
      return known;
    }
    return grown(all);
  };
  return pipe(steps, Arr.map(arrowOf), Arr.dedupeWith(isSameArrow), grown);
};

const cyclesIn = (steps: readonly Step[]): readonly Found[] => {
  const arrows = closureOf(steps);
  const leads = (source: string, target: string): boolean =>
    pipe(
      arrows,
      Arr.some((arrow) => isSameArrow(arrow, { source, target })),
    );
  const names = pipe(
    steps,
    Arr.flatMap(({ source, target }) => [source, target]),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
  const membersOf = (source: string): string =>
    pipe(
      names,
      Arr.filter((name) => leads(source, name) && leads(name, source)),
      Arr.join(", "),
    );
  return pipe(
    steps,
    Arr.filter(({ source, target }) => leads(target, source)),
    Arr.map(({ edge, group, source }) => ({
      file: edge.from,
      line: edge.line,
      column: edge.column,
      rule: "module-cycle",
      message: `is part of an import cycle between the modules ${membersOf(source)} of ${group}. ${SAYS.share}`,
    })),
  );
};

const expectedCycles = (plan: ImportPlan): readonly Found[] =>
  pipe(
    reachedIn(plan),
    Arr.map(stepOf),
    Arr.getSomes,
    Arr.groupBy(({ group }) => group),
    Rec.values,
    Arr.flatMap(cyclesIn),
    inOrder,
  );

const findingsOf =
  (rules: readonly string[]) =>
  (plan: ImportPlan): Effect.Effect<readonly Found[]> => {
    const { language, dir, files, edges } = plan;
    const markers = pipe(
      WORKSPACES,
      Arr.map((workspace) => `${workspace}/${TREE_MARKERS[language]}`),
      Arr.appendAll(BETWEEN[language]),
    );
    const settings = structure({ kinds: TREE_KINDS[language](dir) });
    return lint(settings)({ files: [...files, ...markers], edges }).pipe(
      Effect.map(Arr.filter(({ rule }) => Arr.contains(rules, rule))),
      Effect.orDie,
    );
  };

/** @hime5 wism-rules.test.modules.authority */
const IMPORT_AUTHORITY = "libs/wism-rules/skills/lint-structure/references/module-trees.md";

/** @hime5 wism-rules.test.modules.limits */
const IMPORT_LIMITS = "Up to ten files of up to three folders deep and up to twenty edges.";

/** @hime5 wism-rules.test.modules.tree */
const TREE = "libs/kit/src";

/** @hime5 wism-rules.test.modules.rules */
const RULES: readonly string[] = ["public-api", "wildcard-export", "module-cycle"];

/** @hime5 wism-rules.test.modules.nouns */
const NOUNS: Readonly<Record<Language, string>> = { typescript: "entry file", rust: "module" };

const isAround = (from: Reached["from"], names: readonly string[]): boolean =>
  Arr.contains(around(from), joined(...names));

const passes = ({ from, to }: Reached): boolean =>
  isAround(from, to.folders) || (to.leaf === "" && isAround(from, parentOf(to.folders)));

/** @hime5 wism-rules.test.modules.module-names */
const MODULE_NAMES: Readonly<Record<Language, (tree: string, folder: string) => string>> = {
  typescript: (tree, folder) => joined(tree, folder),
  rust: (_tree, folder) => `crate::${Arr.join(Str.split(folder, "/"), "::")}`,
};

const moduleName = (language: Language, { from, to }: Reached): string =>
  pipe(
    around(to),
    Arr.findFirst((folder) => !Arr.contains(around(from), folder)),
    Option.map((folder) => MODULE_NAMES[language](to.tree, folder)),
    Option.getOrElse(() => ""),
  );

const expectedEntries = (plan: ImportPlan): readonly Found[] =>
  pipe(
    reachedIn(plan),
    Arr.filter((reached) => !passes(reached)),
    Arr.map((reached) => ({
      file: reached.edge.from,
      line: reached.edge.line,
      column: reached.edge.column,
      rule: "public-api",
      message: `reaches into ${moduleName(plan.language, reached)} past its entry file (${reached.edge.specifier}). ${SAYS.ownEntry}`,
    })),
  );

const expectedWildcards = (plan: ImportPlan): readonly Found[] =>
  pipe(
    reachedIn(plan),
    Arr.filter(({ edge, from }) => isWildcard(edge) && from.inTree && from.leaf === ""),
    Arr.map(({ edge }) => ({
      file: edge.from,
      line: edge.line,
      column: edge.column,
      rule: "wildcard-export",
      message: `re-exports everything from ${edge.specifier}. Name what the ${NOUNS[plan.language]} exports.`,
    })),
  );

const importInWhole = (): WrittenImports => ({
  dir: "",
  files: [
    { place: "libs/kit/bin", folders: [], name: "run.ts" },
    { place: "libs/kit", folders: ["parse"], name: "read.ts" },
  ],
  links: [{ from: 0, to: 1, wildcard: false, listed: true }],
});

const deepImport = (name: string) => (): WrittenImports => ({
  dir: "src",
  files: [
    { place: TREE, folders: [], name },
    { place: TREE, folders: ["parse", "lex"], name },
  ],
  links: [{ from: 0, to: 1, wildcard: false, listed: true }],
});

const wildcard = (name: string) => (): WrittenImports => ({
  dir: "src",
  files: [
    { place: TREE, folders: [], name },
    { place: TREE, folders: ["parse"], name },
  ],
  links: [{ from: 0, to: 1, wildcard: true, listed: true }],
});

const importInSkill = (): WrittenImports => ({
  dir: "",
  files: [
    { place: "libs/kit/skills/greet/scripts", folders: [], name: "run.ts" },
    { place: "libs/kit", folders: ["parse", "lex"], name: "read.ts" },
  ],
  links: [{ from: 0, to: 1, wildcard: false, listed: true }],
});

const importOfInner = (): WrittenImports => ({
  dir: "src",
  files: [
    { place: TREE, folders: [], name: "index.ts" },
    { place: `${TREE}/inner/src`, folders: [], name: "read.ts" },
    { place: TREE, folders: ["parse"], name: "read.ts" },
  ],
  links: [
    { from: 0, to: 1, wildcard: false, listed: true },
    { from: 0, to: 2, wildcard: false, listed: true },
  ],
});

const commandOfOneName = (): WrittenImports => ({
  dir: "src",
  files: [
    { place: "libs/kit/bin", folders: [], name: "run.ts" },
    { place: TREE, folders: [], name: "read.ts" },
    { place: TREE, folders: [], name: "run.ts" },
    { place: TREE, folders: ["parse"], name: "index.ts" },
    { place: TREE, folders: ["lex"], name: "index.ts" },
  ],
  links: [
    { from: 0, to: 1, wildcard: false, listed: true },
    { from: 1, to: 2, wildcard: false, listed: true },
    { from: 3, to: 4, wildcard: false, listed: true },
    { from: 4, to: 3, wildcard: false, listed: true },
  ],
});

const cycle = (name: string) => (): WrittenImports => ({
  dir: "src",
  files: [
    { place: TREE, folders: ["parse"], name },
    { place: TREE, folders: ["lex"], name },
    { place: TREE, folders: ["parse", "lex"], name },
  ],
  links: [
    { from: 0, to: 1, wildcard: false, listed: true },
    { from: 1, to: 2, wildcard: false, listed: true },
  ],
});

oracleProperty({
  id: "wism-rules.modules.script-entries",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "An import of a script in the same workspace passes when the script sits in a folder around the importing file or is the index file of a folder there, and is reported otherwise. A file outside the tree counts as sitting at its top, and a skill or a crate inside the workspace changes nothing.",
    authority: IMPORT_AUTHORITY,
    limits: IMPORT_LIMITS,
  },
  histories: {
    arbitrary: historiesOf("typescript"),
    constructed: [
      { name: "an entry two folders down", enters: [REPORTED], build: deepImport("index.ts") },
      { name: "a workspace inside the tree", enters: [REPORTED], build: importOfInner },
      { name: "the workspace as the tree", enters: [REPORTED], build: importInWhole },
      { name: "a script of a skill", enters: [REPORTED], build: importInSkill },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: importPlanOf("typescript"),
  model: (plan) => inOrder(expectedEntries(plan)),
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(findingsOf(["public-api"])(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every import past an entry", observedFindings(observations), expected) ??
    pass,
});

oracleProperty({
  id: "wism-rules.modules.script-wildcards",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "A wildcard re-export of a script in the same workspace is reported exactly when an index file inside the tree writes it.",
    authority: IMPORT_AUTHORITY,
    limits: IMPORT_LIMITS,
  },
  histories: {
    arbitrary: historiesOf("typescript"),
    constructed: [
      { name: "a wildcard in an entry", enters: [REPORTED], build: wildcard("index.ts") },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: importPlanOf("typescript"),
  model: (plan) => inOrder(expectedWildcards(plan)),
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(findingsOf(["wildcard-export"])(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every wildcard", observedFindings(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism-rules.modules.script-cycles",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "An import is reported exactly when the two modules that it joins below their shared folder lead back to each other, and the message names every module that both lead to and come from.",
    authority: IMPORT_AUTHORITY,
    limits: IMPORT_LIMITS,
  },
  histories: {
    arbitrary: historiesOf("typescript"),
    constructed: [
      { name: "two folders", enters: [REPORTED], build: cycle("index.ts") },
      { name: "a command named like a module", enters: [REPORTED], build: commandOfOneName },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: importPlanOf("typescript"),
  model: expectedCycles,
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(findingsOf(["module-cycle"])(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every step of a cycle", observedFindings(observations), expected) ?? pass,
});

/** @hime5 wism-rules.test.modules.chain */
interface Chain {
  readonly modules: number;
  readonly isClosed: boolean;
}

/** @hime5 wism-rules.test.modules.chains */
const CHAINS: readonly Chain[] = [
  { modules: 5000, isClosed: false },
  { modules: 500, isClosed: true },
];

const namesIn = ({ modules }: Chain): readonly string[] =>
  Arr.makeBy(modules, (index) => `m${String(index)}`);

const importedIn = (chain: Chain): readonly string[] => {
  const [first, ...imported] = namesIn(chain);
  if (chain.isClosed && typeof first === "string") {
    return [...imported, first];
  }
  return imported;
};

const chained = (chain: Chain): readonly Edge[] =>
  pipe(
    Arr.zip(namesIn(chain), importedIn(chain)),
    Arr.map(([source, imported], index) => ({
      from: `${TREE}/${source}/index.ts`,
      specifier: "the next module",
      target: { type: "file" as const, value: `${TREE}/${imported}/index.ts` },
      line: index + AT_START.line,
      column: 1,
      names: NAMED,
      isTest: false,
    })),
  );

const namesOfChain = (chain: Chain): string =>
  pipe(namesIn(chain), Arr.sortBy(Order.String), Arr.join(", "));

oracleProperty({
  id: "wism-rules.modules.long-chains",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "A chain of thousands of modules that each import the next one is no cycle, and is one cycle of all of them when the last one imports the first.",
    authority: IMPORT_AUTHORITY,
    limits: "Two chains of TypeScript modules in one directory.",
  },
  histories: { enumerated: CHAINS },
  model: (chain: Chain) =>
    pipe(
      chained(chain),
      Arr.filter(() => chain.isClosed),
      Arr.map(({ from, line, column }) => ({
        rule: "module-cycle",
        file: from,
        line,
        column,
        message: `is part of an import cycle between the modules ${namesOfChain(chain)} of ${TREE}. ${SAYS.share}`,
      })),
      inOrder,
    ),
  driver: (chain: Chain, observe) => {
    const edges = chained(chain);
    const files = pipe(
      edges,
      Arr.flatMap((edge) => [edge.from, fileOf(edge)]),
      Arr.append("libs/kit/package.json"),
      Arr.dedupe,
    );
    const settings = structure({ kinds: [moduleTree()] });
    return lint(settings)({ files, edges }).pipe(Effect.orDie, observing(observe));
  },
  check: (_chain, observations, expected) =>
    differs(FINDINGS, "every step of a cycle", observedFindings(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism-rules.modules.rust",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "In a crate, a path passes when its module is around the module that writes it or directly below one that is, every wildcard re-export is reported, and the cycles are found as in TypeScript. Files of src/bin and outside src are not checked, and a skill or a workspace inside the crate changes nothing.",
    authority: IMPORT_AUTHORITY,
    limits: IMPORT_LIMITS,
  },
  histories: {
    arbitrary: historiesOf("rust"),
    constructed: [
      { name: "a module two levels down", enters: [REPORTED], build: deepImport("mod.rs") },
      { name: "a wildcard", enters: [REPORTED], build: wildcard("mod.rs") },
      { name: "two modules", enters: [REPORTED], build: cycle("mod.rs") },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: importPlanOf("rust"),
  model: (plan) =>
    inOrder([...expectedEntries(plan), ...expectedWildcards(plan), ...expectedCycles(plan)]),
  reached: reportedState,
  driver: (plan, observe) => observing(observe)(findingsOf(RULES)(plan)),
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every finding", observedFindings(observations), expected) ?? pass,
});

/** @hime5 wism-rules.test.modules.rust-path */
interface RustPath {
  readonly file: string;
  readonly crate: string;
  readonly from: string;
  readonly module: string;
  readonly reached: string;
  readonly isOnCycle: boolean;
}

const rustEdge = ({ file, crate, from, module, reached }: RustPath, index: number): Edge => ({
  from: `${TREE}/${file}.rs`,
  specifier: `crate::${module}::Kit`,
  target: {
    type: "module",
    crate: `${TREE}/${crate}.rs`,
    from: [from],
    module: [module],
    item: ["Kit"],
    file: `${TREE}/${reached}.rs`,
  },
  line: index + AT_START.line,
  column: 1,
  names: [{ name: "Kit" }],
  isTest: false,
});

/** @hime5 wism-rules.test.modules.crates */
const CRATES: readonly {
  readonly name: string;
  readonly paths: readonly RustPath[];
}[] = [
  {
    name: "two crates of one package that each go one way",
    paths: [
      {
        file: "lex",
        crate: "lib",
        from: "lex",
        module: "parse",
        reached: "parse",
        isOnCycle: false,
      },
      {
        file: "run/parse",
        crate: "main",
        from: "parse",
        module: "lex",
        reached: "run/lex",
        isOnCycle: false,
      },
    ],
  },
  {
    name: "one crate beside another that goes one way",
    paths: [
      {
        file: "lex",
        crate: "lib",
        from: "lex",
        module: "parse",
        reached: "parse",
        isOnCycle: false,
      },
      {
        file: "run/parse",
        crate: "main",
        from: "parse",
        module: "lex",
        reached: "run/lex",
        isOnCycle: true,
      },
      {
        file: "run/lex",
        crate: "main",
        from: "lex",
        module: "parse",
        reached: "run/parse",
        isOnCycle: true,
      },
    ],
  },
  {
    name: "a file that is two modules, of which the second is on the cycle",
    paths: [
      {
        file: "shared",
        crate: "lib",
        from: "ask",
        module: "lex",
        reached: "lex",
        isOnCycle: false,
      },
      {
        file: "shared",
        crate: "lib",
        from: "parse",
        module: "lex",
        reached: "lex",
        isOnCycle: true,
      },
      {
        file: "lex",
        crate: "lib",
        from: "lex",
        module: "parse",
        reached: "shared",
        isOnCycle: true,
      },
    ],
  },
  {
    name: "a file that is two modules, which one path leads between",
    paths: [
      {
        file: "shared",
        crate: "lib",
        from: "lex",
        module: "parse",
        reached: "shared",
        isOnCycle: true,
      },
      {
        file: "shared",
        crate: "lib",
        from: "parse",
        module: "lex",
        reached: "shared",
        isOnCycle: true,
      },
    ],
  },
];

type Crates = (typeof CRATES)[number];

const cratesEdges = ({ paths }: Crates): readonly Edge[] => pipe(paths, Arr.map(rustEdge));

oracleProperty({
  id: "wism-rules.modules.crates",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "A cycle is one of modules of one crate. The crates of a package that share a directory are apart, and a file that is several modules stands for each of them by itself.",
    authority: IMPORT_AUTHORITY,
    limits: "Four packages with the modules lex and parse directly below src.",
  },
  histories: { enumerated: CRATES },
  model: (crates: Crates) =>
    pipe(
      Arr.zip(crates.paths, cratesEdges(crates)),
      Arr.filter(([{ isOnCycle }]) => isOnCycle),
      Arr.map(([, { from, line, column }]) => ({
        rule: "module-cycle",
        file: from,
        line,
        column,
        message: `is part of an import cycle between the modules lex, parse of ${TREE}. ${SAYS.share}`,
      })),
      inOrder,
    ),
  driver: (crates: Crates, observe) => {
    const edges = cratesEdges(crates);
    const files = pipe(
      edges,
      Arr.flatMap((edge) => [edge.from, fileOf(edge)]),
      Arr.append("libs/kit/Cargo.toml"),
      Arr.dedupe,
    );
    const settings = structure({ kinds: [moduleTree({ language: "rust" })] });
    return lint(settings)({ files, edges }).pipe(Effect.orDie, observing(observe));
  },
  check: (_crates, observations, expected) =>
    differs(FINDINGS, "every step of a cycle", observedFindings(observations), expected) ?? pass,
});

const isEntry = (path: string): boolean => {
  const [top, ...inner] = Str.split(path, "/");
  const [name, index, ...deeper] = inner;
  const isDirect =
    Arr.contains(["src", "bin"], top) &&
    Arr.isArrayNonEmpty(inner) &&
    name === Arr.join(inner, "/");
  const isIndex = top === "src" && Arr.contains(INDEX_FILES, index);
  return isDirect || (isIndex && Arr.isReadonlyArrayEmpty(deeper));
};

/** @hime5 wism-rules.test.public-entry.paths */
type Paths = readonly (readonly string[])[];

/** @hime5 wism-rules.test.public-entry.part-arbitrary */
const part = constantFrom(
  "src",
  "src",
  "bin",
  "lib",
  "parse",
  "index.ts",
  "index.tsx",
  "index.js",
  "index.d.ts",
  "index.server.ts",
  "index.client.tsx",
  "index.server.test.ts",
  "index.test.ts",
  "index.stories.tsx",
  "index.json",
  "lib.rs",
  "mod.rs",
  "lex.ts",
  "my-index.ts",
);

/** @hime5 wism-rules.test.public-entry.parts-arbitrary */
const parts = array(part, { minLength: 1, maxLength: 4 });

const entriesIn = (paths: Paths, accepts: (path: string) => boolean): readonly string[] =>
  pipe(
    paths,
    Arr.map((written) => Arr.join(written, "/")),
    Arr.filter((path) => accepts(path)),
  );

oracleProperty({
  id: "wism-rules.kind.public-entry",
  owns: ["src/kind/module-path.ts#isPublicEntry"],
  law: {
    statement:
      "A public entry of a TypeScript workspace is bin/<file>, a file directly in src, or the index file of a module directly in src, which is index, index.server or index.client with the extension of a script or a declaration.",
    authority: IMPORT_AUTHORITY,
    limits: "Evaluated on up to eight paths of up to four parts.",
  },
  histories: {
    arbitrary: array(parts, { maxLength: 8 }),
    constructed: [
      {
        name: "the index file of a module",
        enters: [REPORTED],
        build: (): Paths => [["src", "parse", "index.ts"]],
      },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (paths: Paths) => entriesIn(paths, isEntry),
  reached: reportedState,
  driver: (paths: Paths, observe) => {
    observe(FINDINGS, entriesIn(paths, isPublicEntry));
  },
  check: (_paths, observations, expected) =>
    differs(FINDINGS, "the public entries", observedFindings(observations), expected) ?? pass,
});
