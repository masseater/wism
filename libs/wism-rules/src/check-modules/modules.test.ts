import type { defineRule } from "@r_masseater/wism";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, nat, record, uniqueArray } from "fast-check";
import type { Arbitrary } from "fast-check";

import type { Finding } from "#/finding.ts";
import { moduleTree, skill } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

import { checkModules } from "./modules.ts";

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["check"]>[0];

type Edge = RuleContext["edges"][number];

/** @hime5 wism.test.modules.language */
type Language = "typescript" | "rust";

/** @hime5 wism.test.modules.written-file */
interface WrittenFile {
  readonly place: string;
  readonly folders: readonly string[];
  readonly name: string;
}

/** @hime5 wism.test.modules.written-link */
interface WrittenLink {
  readonly from: number;
  readonly to: number;
  readonly wildcard: boolean;
  readonly listed: boolean;
}

/** @hime5 wism.test.modules.written */
interface Written {
  readonly dir: string;
  readonly files: readonly WrittenFile[];
  readonly links: readonly WrittenLink[];
}

/** @hime5 wism.test.modules.plan */
interface Plan {
  readonly language: Language;
  readonly dir: string;
  readonly files: readonly string[];
  readonly edges: readonly Edge[];
}

/** @hime5 wism.test.modules.held */
interface Held {
  readonly folders: readonly string[];
  readonly leaf: string;
  readonly inTree: boolean;
}

/** @hime5 wism.test.modules.spot */
interface Spot extends Held {
  readonly tree: string;
}

/** @hime5 wism.test.modules.reached */
interface Reached {
  readonly edge: Edge;
  readonly from: Spot;
  readonly to: Spot;
}

/** @hime5 wism.test.modules.arrow */
interface Arrow {
  readonly source: string;
  readonly target: string;
}

/** @hime5 wism.test.modules.step */
interface Step extends Arrow {
  readonly edge: Edge;
  readonly group: string;
}

/** @hime5 wism.test.modules.none */
const NONE = 0;

/** @hime5 wism.test.modules.one */
const ONE = 1;

/** @hime5 wism.test.modules.workspaces */
const WORKSPACES: readonly string[] = ["libs/kit/src/inner", "libs/kit", "libs/tool"];

/** @hime5 wism.test.modules.markers */
const MARKERS: Readonly<Record<Language, string>> = {
  typescript: "package.json",
  rust: "Cargo.toml",
};

/** @hime5 wism.test.modules.kinds */
const KINDS: Readonly<Record<Language, (dir: string) => readonly Kind[]>> = {
  typescript: (dir) => [moduleTree({ dir }), moduleTree({ language: "rust" }), skill()],
  rust: (dir) => [moduleTree({ dir, language: "rust" }), moduleTree(), skill()],
};

/** @hime5 wism.test.modules.between */
const BETWEEN: Readonly<Record<Language, readonly string[]>> = {
  typescript: ["libs/kit/src/native/Cargo.toml", "libs/kit/skills/greet/SKILL.md"],
  rust: ["libs/kit/src/native/package.json", "libs/kit/src/parse/SKILL.md"],
};

/** @hime5 wism.test.modules.dirs */
const DIRS: Readonly<Record<Language, readonly string[]>> = {
  typescript: ["src", "src", "src", ""],
  rust: ["src"],
};

/** @hime5 wism.test.modules.names */
const NAMES: Readonly<Record<Language, readonly string[]>> = {
  typescript: ["index.ts", "index.tsx", "read.ts", "run.ts", "data.json"],
  rust: ["lib.rs", "mod.rs", "read.rs", "run.rs"],
};

const slashed = (parts: readonly string[]): string =>
  pipe(parts, Arr.filter(Str.isNonEmpty), Arr.join("/"));

const pathOf = ({ place, folders, name }: WrittenFile): string =>
  slashed([place, ...folders, name]);

/** @hime5 wism.test.modules.link-arbitrary */
const link = record({
  from: nat({ max: 9 }),
  to: nat({ max: 9 }),
  wildcard: boolean(),
  listed: constantFrom(true, true, true, false),
});

/** @hime5 wism.test.modules.folders-arbitrary */
const folders = array(constantFrom("parse", "lex"), { maxLength: 3, size: "small" });

/** @hime5 wism.test.modules.place-arbitrary */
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

const historiesOf = (language: Language): Arbitrary<Written> => {
  const name = constantFrom(...NAMES[language]);
  const file = record({ place, folders, name });
  return record({
    dir: constantFrom(...DIRS[language]),
    files: uniqueArray(file, { selector: pathOf, minLength: ONE, maxLength: 10 }),
    links: array(link, { maxLength: 20, size: "medium" }),
  });
};

/** @hime5 wism.test.modules.held-by-language */
const HELD: Readonly<Record<Language, (parts: readonly string[]) => Held>> = {
  typescript: (parts) => ({
    folders: Arr.dropRight(parts, ONE),
    leaf: pipe(
      Arr.last(parts),
      Option.filter((name) => !Str.startsWith("index.")(name)),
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

/** @hime5 wism.test.modules.outside */
const OUTSIDE: Held = { folders: [], leaf: "", inTree: false };

const spotOf = (
  { language, dir }: Pick<Plan, "language" | "dir">,
  path: string,
): Option.Option<Spot> =>
  pipe(
    WORKSPACES,
    Arr.findFirst((workspace) => Str.startsWith(`${workspace}/`)(path)),
    Option.map((workspace) => {
      const tree = slashed([workspace, dir]);
      if (!Str.startsWith(`${tree}/`)(path)) {
        return { tree, ...OUTSIDE };
      }
      const inner = Str.slice(tree.length + ONE)(path);
      return { tree, ...HELD[language](Str.split(inner, "/")) };
    }),
  );

/** @hime5 wism.test.modules.targets */
const TARGETS: Readonly<Record<Language, (path: string, listed: boolean) => Edge["target"]>> = {
  typescript: (path, listed) => {
    if (listed) {
      return { type: "file", value: path };
    }
    return { type: "file", value: `${path}.unlisted.ts` };
  },
  rust: (file, listed) => {
    if (listed) {
      return { type: "module", value: ["kit"], file };
    }
    return { type: "module", value: ["kit"] };
  },
};

const planOf =
  (language: Language) =>
  ({ dir, files, links }: Written): Plan => {
    const paths = pipe(files, Arr.map(pathOf));
    const at = (index: number): string => paths[index % paths.length] ?? "";
    return {
      language,
      dir,
      files: paths,
      edges: pipe(
        links,
        Arr.map(({ from, to, wildcard, listed }, index) => ({
          from: at(from),
          specifier: `./${String(to)}`,
          target: TARGETS[language](at(to), listed),
          line: index + ONE,
          column: ONE,
          wildcard,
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

/** @hime5 wism.test.modules.code */
const CODE: readonly string[] = [".ts", ".tsx", ".rs"];

const isCode = (path: string): boolean =>
  pipe(
    CODE,
    Arr.some((ending) => Str.endsWith(ending)(path)),
  );

const endsOf = (plan: Plan, edge: Edge): Option.Option<Omit<Reached, "edge">> =>
  Option.all({ from: spotOf(plan, edge.from), to: spotOf(plan, fileOf(edge)) });

const reachedIn = (plan: Plan): readonly Reached[] =>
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
  pipe(
    Arr.range(NONE, names.length),
    Arr.map((count) => slashed(Arr.take(names, count))),
  );

const stepOf = ({ edge, from, to }: Reached): Option.Option<Step> => {
  const both = pipe(
    around(from),
    Arr.filter((folder) => Arr.contains(around(to), folder)),
  );
  const shared = both.length - ONE;
  const source = from.folders[shared] ?? from.leaf;
  const target = to.folders[shared] ?? to.leaf;
  const group = slashed([from.tree, ...Arr.take(from.folders, shared)]);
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
  let known: readonly Arrow[] = pipe(steps, Arr.map(arrowOf), Arr.dedupeWith(isSameArrow));
  let size = NONE;
  while (known.length > size) {
    size = known.length;
    const longer = pipe(known, Arr.flatMap(further(steps)));
    known = Arr.dedupeWith([...known, ...longer], isSameArrow);
  }
  return known;
};

const cyclesIn = (steps: readonly Step[]): readonly Finding[] => {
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
      path: edge.from,
      line: edge.line,
      column: edge.column,
      rule: "module-cycle",
      message: `is part of an import cycle between the modules ${membersOf(source)} of ${group}. Move what they share into a module that both of them import.`,
    })),
  );
};

const byLine = (findings: readonly Finding[]): readonly Finding[] =>
  pipe(findings, Arr.sortBy(Order.mapInput(Order.Number, ({ line }: Finding) => line)));

const expectedCycles = (plan: Plan): readonly Finding[] =>
  pipe(
    reachedIn(plan),
    Arr.map(stepOf),
    Arr.getSomes,
    Arr.groupBy(({ group }) => group),
    Rec.values,
    Arr.flatMap(cyclesIn),
    byLine,
  );

const findingsOf =
  (rule: string) =>
  (plan: Plan): readonly Finding[] => {
    const { language, dir, files, edges } = plan;
    const markers = pipe(
      WORKSPACES,
      Arr.map((workspace) => `${workspace}/${MARKERS[language]}`),
      Arr.appendAll(BETWEEN[language]),
    );
    const moduleAt = (path: string): readonly string[] =>
      pipe(spotOf(plan, path), Option.match({ onNone: () => [], onSome: (spot) => spot.folders }));
    const modules = pipe(
      files,
      Arr.map((path) => [path, moduleAt(path)] as const),
      Rec.fromEntries,
    );
    const layout = makeLayout(KINDS[language](dir))([...files, ...markers]);
    return pipe(
      checkModules({ edges, modules })(layout),
      Arr.filter((finding) => finding.rule === rule),
      byLine,
    );
  };

/** @hime5 wism.test.modules.runs */
const RUNS = 300;

/** @hime5 wism.test.modules.first */
const FIRST = 1;

/** @hime5 wism.test.modules.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST];

/** @hime5 wism.test.modules.authority */
const AUTHORITY = "libs/wism-rules/skills/lint-structure/references/module-trees.md";

/** @hime5 wism.test.modules.limits */
const LIMITS = "Up to ten files of up to three folders deep and up to twenty edges.";

/** @hime5 wism.test.modules.findings */
const FINDINGS = "findings";

/** @hime5 wism.test.modules.reported */
const REPORTED = "reported";

/** @hime5 wism.test.modules.tree */
const TREE = "libs/kit/src";

/** @hime5 wism.test.modules.rules */
const RULES: readonly string[] = ["public-api", "wildcard-export", "module-cycle"];

/** @hime5 wism.test.modules.nouns */
const NOUNS: Readonly<Record<Language, string>> = { typescript: "entry file", rust: "module" };

const observedFindings = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.findFirst(({ checkpoint }) => checkpoint === FINDINGS),
    Option.match({
      onNone: (): unknown => ({ missingCheckpoint: FINDINGS }),
      onSome: ({ value }) => value,
    }),
  );

const reachedStates = (
  _plan: Plan,
  _trace: unknown,
  expected: readonly Finding[],
): readonly string[] =>
  Arr.match(expected, { onEmpty: (): readonly string[] => [], onNonEmpty: () => [REPORTED] });

const isAround = (from: Reached["from"], names: readonly string[]): boolean =>
  Arr.contains(around(from), slashed(names));

const passes = ({ from, to }: Reached): boolean =>
  isAround(from, to.folders) ||
  (to.leaf === "" && isAround(from, Arr.dropRight(to.folders, FIRST)));

/** @hime5 wism.test.modules.module-names */
const MODULE_NAMES: Readonly<Record<Language, (tree: string, folder: string) => string>> = {
  typescript: (tree, folder) => slashed([tree, folder]),
  rust: (_tree, folder) => `crate::${Arr.join(Str.split(folder, "/"), "::")}`,
};

const moduleName = (language: Language, { from, to }: Reached): string =>
  pipe(
    around(to),
    Arr.findFirst((folder) => !Arr.contains(around(from), folder)),
    Option.map((folder) => MODULE_NAMES[language](to.tree, folder)),
    Option.getOrElse(() => ""),
  );

const expectedEntries = (plan: Plan): readonly Finding[] =>
  pipe(
    reachedIn(plan),
    Arr.filter((reached) => !passes(reached)),
    Arr.map((reached) => ({
      path: reached.edge.from,
      line: reached.edge.line,
      column: reached.edge.column,
      rule: "public-api",
      message: `reaches into ${moduleName(plan.language, reached)} past its entry file (${reached.edge.specifier}). Import the module's entry file instead and export what other modules use from there.`,
    })),
  );

const expectedWildcards = (plan: Plan): readonly Finding[] =>
  pipe(
    reachedIn(plan),
    Arr.filter(({ edge, from }) => edge.wildcard && from.inTree && from.leaf === ""),
    Arr.map(({ edge }) => ({
      path: edge.from,
      line: edge.line,
      column: edge.column,
      rule: "wildcard-export",
      message: `re-exports everything from ${edge.specifier}. Name what the ${NOUNS[plan.language]} exports.`,
    })),
  );

const importInWhole = (): Written => ({
  dir: "",
  files: [
    { place: "libs/kit/bin", folders: [], name: "run.ts" },
    { place: "libs/kit", folders: ["parse"], name: "read.ts" },
  ],
  links: [{ from: 0, to: 1, wildcard: false, listed: true }],
});

const deepImport = (name: string) => (): Written => ({
  dir: "src",
  files: [
    { place: TREE, folders: [], name },
    { place: TREE, folders: ["parse", "lex"], name },
  ],
  links: [{ from: 0, to: 1, wildcard: false, listed: true }],
});

const wildcard = (name: string) => (): Written => ({
  dir: "src",
  files: [
    { place: TREE, folders: [], name },
    { place: TREE, folders: ["parse"], name },
  ],
  links: [{ from: 0, to: 1, wildcard: true, listed: true }],
});

const importInSkill = (): Written => ({
  dir: "",
  files: [
    { place: "libs/kit/skills/greet/scripts", folders: [], name: "run.ts" },
    { place: "libs/kit", folders: ["parse", "lex"], name: "read.ts" },
  ],
  links: [{ from: 0, to: 1, wildcard: false, listed: true }],
});

const importOfInner = (): Written => ({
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

const commandOfOneName = (): Written => ({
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

const cycle = (name: string) => (): Written => ({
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
  id: "wism.modules.script-entries",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "An import of a script in the same workspace passes when the script sits in a folder around the importing file or is the index file of a folder there, and is reported otherwise. A file outside the tree counts as sitting at its top, and a skill or a crate inside the workspace changes nothing.",
    authority: AUTHORITY,
    limits: LIMITS,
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
  resolve: planOf("typescript"),
  model: expectedEntries,
  reached: reachedStates,
  driver: (plan, observe) => {
    observe(FINDINGS, findingsOf("public-api")(plan));
  },
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every import past an entry", observedFindings(observations), expected) ??
    pass,
});

oracleProperty({
  id: "wism.modules.script-wildcards",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "A wildcard re-export of a script in the same workspace is reported exactly when an index file inside the tree writes it.",
    authority: AUTHORITY,
    limits: LIMITS,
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
  resolve: planOf("typescript"),
  model: expectedWildcards,
  reached: reachedStates,
  driver: (plan, observe) => {
    observe(FINDINGS, findingsOf("wildcard-export")(plan));
  },
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every wildcard", observedFindings(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism.modules.script-cycles",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "An import is reported exactly when the two modules that it joins below their shared folder lead back to each other, and the message names every module that both lead to and come from.",
    authority: AUTHORITY,
    limits: LIMITS,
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
  resolve: planOf("typescript"),
  model: expectedCycles,
  reached: reachedStates,
  driver: (plan, observe) => {
    observe(FINDINGS, findingsOf("module-cycle")(plan));
  },
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every step of a cycle", observedFindings(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism.modules.rust",
  owns: ["src/check-modules/modules.ts#checkModules"],
  law: {
    statement:
      "In a crate, a path passes when its module is around the module that writes it or directly below one that is, every wildcard re-export is reported, and the cycles are found as in TypeScript. Files of src/bin and outside src are not checked, and a skill or a workspace inside the crate changes nothing.",
    authority: AUTHORITY,
    limits: LIMITS,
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
  resolve: planOf("rust"),
  model: (plan) => [...expectedEntries(plan), ...expectedWildcards(plan), ...expectedCycles(plan)],
  reached: reachedStates,
  driver: (plan, observe) => {
    const found = pipe(
      RULES,
      Arr.flatMap((rule) => findingsOf(rule)(plan)),
    );
    observe(FINDINGS, found);
  },
  check: (_plan, observations, expected) =>
    differs(FINDINGS, "every finding", observedFindings(observations), expected) ?? pass,
});
