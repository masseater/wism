import type { defineRule } from "@r_masseater/wism";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { array, constantFrom, record } from "fast-check";
import type { Arbitrary } from "fast-check";

import { colocation, moduleTree, structure } from "./index.ts";

type Rule = ReturnType<typeof defineRule>;

type RuleContext = Parameters<Rule["check"]>[0];

type Edge = RuleContext["edges"][number];

type Names = Edge["names"];

type Repository = Pick<RuleContext, "edges" | "exports" | "tests">;

/** @hime5 wism-rules.test.gravity.found */
interface Found {
  readonly file: string;
  readonly message: string;
}

/** @hime5 wism-rules.test.gravity.exported */
interface Exported {
  readonly file: string;
  readonly name: string;
}

/** @hime5 wism-rules.test.gravity.component */
interface Component {
  readonly file: string;
  readonly names: readonly string[];
  readonly users: readonly string[];
}

/** @hime5 wism-rules.test.gravity.authority */
const AUTHORITY = "libs/wism-rules/skills/lint-structure/references/colocation.md";

/** @hime5 wism-rules.test.gravity.limits */
const LIMITS =
  "Evaluated on one workspace of twenty source files in five nested directories with up to twenty-four imports and exports between them, a file outside src and the package.json.";

/** @hime5 wism-rules.test.gravity.runs */
const RUNS = 500;

/** @hime5 wism-rules.test.gravity.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 wism-rules.test.gravity.checkpoint */
const FINDINGS = "findings";

/** @hime5 wism-rules.test.gravity.reported */
const REPORTED = "reported";

/** @hime5 wism-rules.test.gravity.root */
const ROOT = "src";

/** @hime5 wism-rules.test.gravity.directories */
const DIRECTORIES: readonly string[] = [ROOT, "src/a", "src/b", "src/a/x", "src/b/x"];

const filesNamed = (names: readonly string[]): readonly string[] =>
  pipe(
    DIRECTORIES,
    Arr.flatMap((directory) =>
      pipe(
        names,
        Arr.map((name) => `${directory}/${name}`),
      ),
    ),
  );

/** @hime5 wism-rules.test.gravity.written */
const WRITTEN: readonly string[] = filesNamed(["index.ts", "m.ts", "n.ts"]);

/** @hime5 wism-rules.test.gravity.tests */
const TESTS: readonly string[] = filesNamed(["m.test.ts"]);

/** @hime5 wism-rules.test.gravity.outside */
const OUTSIDE: readonly string[] = ["package.json", "bin/cli.ts"];

/** @hime5 wism-rules.test.gravity.callers */
const CALLERS: readonly string[] = ["callers of the package"];

/** @hime5 wism-rules.test.gravity.files */
const FILES: readonly string[] = [...WRITTEN, ...TESTS, ...OUTSIDE];

const isOneOf =
  (files: readonly string[]) =>
  (file: string): boolean =>
    Arr.contains(files, file);

const isWritten = isOneOf(WRITTEN);

const isTestFile = isOneOf(TESTS);

/** @hime5 wism-rules.test.gravity.everything */
const EVERYTHING = "*";

/** @hime5 wism-rules.test.gravity.default */
const DEFAULT = "default";

/** @hime5 wism-rules.test.gravity.exported-names */
const NAMES: readonly string[] = ["part", "quota", "rest", DEFAULT];

const importOf = (from: string, file: string, names: Names): Edge => ({
  from,
  specifier: file,
  target: { type: "file", value: file },
  line: 1,
  column: 1,
  names,
  isTest: isTestFile(from),
});

/** @hime5 wism-rules.test.gravity.form */
type Form = "use" | "use all" | "effects" | "pass" | "pass all" | "pass as";

/** @hime5 wism-rules.test.gravity.link */
interface Link {
  readonly from: string;
  readonly file: string;
  readonly form: Form;
  readonly name: string;
  readonly as: string;
  readonly isTest: boolean;
}

/** @hime5 wism-rules.test.gravity.plan */
interface Plan {
  readonly links: readonly Link[];
  readonly declared: readonly (Exported & { readonly component: number })[];
}

/** @hime5 wism-rules.test.gravity.forms */
const FORMS: readonly Form[] = [
  "use",
  "use",
  "use",
  "use",
  "pass",
  "pass",
  "use all",
  "effects",
  "pass all",
  "pass as",
];

/** @hime5 wism-rules.test.gravity.components */
const COMPONENTS = { first: 0, second: 1, third: 2, fourth: 3 };

/** @hime5 wism-rules.test.gravity.sizes */
const SIZES = { maxLength: 24, size: "max" } as const;

/** @hime5 wism-rules.test.gravity.any-component */
const anyComponent = constantFrom(...Rec.values(COMPONENTS));

/** @hime5 wism-rules.test.gravity.any-name */
const anyName = constantFrom(...NAMES);

/** @hime5 wism-rules.test.gravity.frequent */
const FREQUENT: readonly string[] = pipe(
  ["src/m.ts", "src/a/m.ts", "src/a/index.ts"],
  Arr.flatMap((file) => Arr.replicate(file, WRITTEN.length)),
);

/** @hime5 wism-rules.test.gravity.any-source */
const anySource = constantFrom(...WRITTEN, ...FREQUENT);

const anyLink: Arbitrary<Link> = record({
  from: constantFrom(...FILES),
  file: anySource,
  form: constantFrom(...FORMS),
  name: anyName,
  as: anyName,
  isTest: constantFrom(false, false, false, true),
});

const anyPlan: Arbitrary<Plan> = record({
  links: array(anyLink, SIZES),
  declared: array(
    record({
      file: anySource,
      name: anyName,
      component: anyComponent,
    }),
    SIZES,
  ),
});

const namesOf = ({ form, name, as }: Link): Names => {
  const names: Readonly<Record<Form, Names>> = {
    use: [{ name }],
    "use all": [{ name: EVERYTHING }],
    effects: [],
    pass: [{ name, as }],
    "pass all": [{ name: EVERYTHING, as: EVERYTHING }],
    "pass as": [{ name: EVERYTHING, as }],
  };
  return names[form];
};

const repositoryOf = ({ links, declared }: Plan): Repository => ({
  edges: pipe(
    links,
    Arr.map((link) => {
      const edge = importOf(link.from, link.file, namesOf(link));
      return { ...edge, isTest: edge.isTest || link.isTest };
    }),
  ),
  tests: [],
  exports: pipe(
    declared,
    Arr.groupBy(({ file }) => file),
    Rec.map((names) =>
      pipe(
        names,
        Arr.map(({ name, component }) => [name, component] as const),
        Rec.fromEntries,
      ),
    ),
  ),
});

const targetOf = ({ target }: Edge): string => {
  if (target.type === "file") {
    return target.value;
  }
  return "";
};

const importsIn = ({ edges }: Repository): readonly Edge[] =>
  pipe(
    edges,
    Arr.filter((edge) => !edge.isTest && edge.from !== targetOf(edge)),
  );

const isDeclared = (repository: Repository, { file, name }: Exported): boolean =>
  Rec.has(repository.exports[file] ?? {}, name) ||
  pipe(
    importsIn(repository),
    Arr.some(
      ({ from, names }) =>
        from === file &&
        pipe(
          names,
          Arr.some(({ as }) => as === name),
        ),
    ),
  );

const passedBy =
  (repository: Repository, { file, name }: Exported) =>
  (edge: Edge): readonly Exported[] =>
    pipe(
      edge.names,
      Arr.flatMap((taken) => {
        const { as } = taken;
        if (targetOf(edge) !== file || Predicate.isUndefined(as)) {
          return [];
        }
        if (as !== EVERYTHING) {
          return pipe(
            [{ file: edge.from, name: as }],
            Arr.filter(() => taken.name === name || taken.name === EVERYTHING),
          );
        }
        const same = { file: edge.from, name };
        return pipe(
          [same],
          Arr.filter(() => name !== DEFAULT && !isDeclared(repository, same)),
        );
      }),
    );

const closed = (repository: Repository, seen: readonly Exported[]): readonly Exported[] => {
  const grown = pipe(
    seen,
    Arr.flatMap((exported) =>
      pipe(importsIn(repository), Arr.flatMap(passedBy(repository, exported))),
    ),
    (passed) => Arr.dedupe([...seen, ...passed]),
  );
  if (grown.length === seen.length) {
    return seen;
  }
  return closed(repository, grown);
};

const takes =
  ({ file, name }: Exported) =>
  (edge: Edge): boolean =>
    targetOf(edge) === file &&
    (Arr.isReadonlyArrayEmpty(edge.names) ||
      pipe(
        edge.names,
        Arr.some(
          (taken) =>
            (taken.name === name || taken.name === EVERYTHING) &&
            (Predicate.isUndefined(taken.as) || !isWritten(edge.from)),
        ),
      ));

const usersOf = (repository: Repository, declared: Exported): readonly string[] =>
  pipe(
    closed(repository, [declared]),
    Arr.flatMap((exported) => [
      ...pipe(
        importsIn(repository),
        Arr.filter(takes(exported)),
        Arr.map(({ from }) => from),
      ),
      ...pipe(
        CALLERS,
        Arr.filter(() => exported.file === `${ROOT}/index.ts`),
      ),
    ]),
    Arr.filter((file) => file !== declared.file),
    Arr.dedupe,
  );

const componentsOf = (repository: Repository, file: string): readonly Component[] => {
  const exports = repository.exports[file];
  if (Predicate.isUndefined(exports)) {
    const users = pipe(
      importsIn(repository),
      Arr.filter((edge) => targetOf(edge) === file && Arr.isReadonlyArrayEmpty(edge.names)),
      Arr.map(({ from }) => from),
    );
    return [{ file, names: [], users }];
  }
  return pipe(
    Rec.keys(exports),
    Arr.map((name) => ({ name, users: usersOf(repository, { file, name }) })),
    Arr.filter(({ users }) => Arr.isReadonlyArrayNonEmpty(users)),
    Arr.groupBy(({ name }) => String(exports[name])),
    Rec.values,
    Arr.map((used) => ({
      file,
      names: pipe(
        used,
        Arr.map(({ name }) => name),
      ),
      users: pipe(
        used,
        Arr.flatMap(({ users }) => users),
      ),
    })),
  );
};

const usedComponents = (repository: Repository): readonly Component[] =>
  pipe(
    WRITTEN,
    Arr.flatMap((file) => componentsOf(repository, file)),
    Arr.filter(({ users }) => Arr.isReadonlyArrayNonEmpty(users)),
  );

const holds =
  (directory: string) =>
  (file: string): boolean =>
    Str.startsWith(`${directory}/`)(file);

const deepestHolding = (files: readonly string[]): string =>
  pipe(
    DIRECTORIES,
    Arr.findLast((directory) => pipe(files, Arr.every(holds(directory)))),
    Option.getOrElse(() => ROOT),
  );

const directoryOf = (file: string): string => deepestHolding([file]);

const isEntryFile = (file: string): boolean => Str.endsWith("/index.ts")(file);

const isPulled = ({ file, users }: Component): boolean =>
  !isEntryFile(file) && holds(directoryOf(file))(deepestHolding(users));

const listed = (names: readonly string[]): string =>
  pipe(names, Arr.sortBy(Order.String), Arr.join(", "));

const pulledIn = (repository: Repository): readonly Found[] =>
  pipe(
    usedComponents(repository),
    Arr.filter(isPulled),
    Arr.groupBy(({ file, users }) => `${file} ${deepestHolding(users)}`),
    Rec.values,
    Arr.map((together) => {
      const { file, users } = Arr.headNonEmpty(together);
      const home = deepestHolding(users);
      const names = pipe(
        together,
        Arr.flatMap((component) => component.names),
      );
      if (Arr.isReadonlyArrayEmpty(names)) {
        return { file, message: `is used only inside ${home}. Move it there.` };
      }
      return {
        file,
        message: `declares ${listed(names)}, used only inside ${home}. Move that code there.`,
      };
    }),
  );

/** @hime5 wism-rules.test.gravity.module */
interface Module {
  readonly directory: string;
  readonly home: string;
}

const misplacedIn = (repository: Repository): readonly Module[] =>
  pipe(
    DIRECTORIES,
    Arr.map((directory) => {
      const users = pipe(
        usedComponents(repository),
        Arr.filter(({ file }) => holds(directory)(file)),
        Arr.flatMap((component) => component.users),
        Arr.filter((file) => !holds(directory)(file)),
      );
      return { directory, users, home: deepestHolding(users) };
    }),
    Arr.filter(
      ({ directory, users, home }) =>
        directory !== ROOT && Arr.isReadonlyArrayNonEmpty(users) && !holds(home)(directory),
    ),
  );

const modulesIn = (repository: Repository): readonly Found[] => {
  const misplaced = misplacedIn(repository);
  return pipe(
    misplaced,
    Arr.filter(
      ({ directory, home }) =>
        !pipe(
          misplaced,
          Arr.some(
            (around) =>
              holds(around.directory)(directory) && holds(home)(`${around.home}/index.ts`),
          ),
        ),
    ),
    Arr.map(({ directory, home }) => ({
      file: `${directory}/index.ts`,
      message: `is the entry file of ${directory}, used only inside ${home}. Move the directory into ${home}.`,
    })),
  );
};

const shareUser = (left: Component, right: Component): boolean =>
  Arr.isReadonlyArrayNonEmpty(Arr.intersection(left.users, right.users));

const connectedTo =
  (components: readonly Component[]) =>
  (group: readonly Component[]): readonly Component[] => {
    const grown = pipe(
      components,
      Arr.filter((component) =>
        pipe(
          group,
          Arr.some((member) => shareUser(component, member)),
        ),
      ),
    );
    if (grown.length === group.length) {
      return grown;
    }
    return connectedTo(components)(grown);
  };

const scatteredIn = (repository: Repository): readonly Found[] =>
  pipe(
    usedComponents(repository),
    Arr.filter((component) => !isEntryFile(component.file) && !isPulled(component)),
    Arr.groupBy(({ file }) => file),
    Rec.toEntries,
    Arr.map(([file, components]) => ({
      file,
      groups: pipe(
        components,
        Arr.map((component) =>
          pipe(
            connectedTo(components)([component]),
            Arr.flatMap(({ names }) => names),
            listed,
          ),
        ),
        Arr.dedupe,
        Arr.sortBy(Order.String),
      ),
    })),
    Arr.filter(({ groups: [, ...others] }) => Arr.isReadonlyArrayNonEmpty(others)),
    Arr.map(({ file, groups }) => ({
      file,
      message: `declares groups that share neither code nor a file that uses them: ${Arr.join(groups, "; ")}. Give each group a file of its own.`,
    })),
  );

/** @hime5 wism-rules.test.gravity.by-text */
const ByText = Order.combine(
  Order.mapInput(Order.String, ({ file }: Found) => file),
  Order.mapInput(Order.String, ({ message }: Found) => message),
);

const inOrder = (found: readonly Found[]): readonly Found[] => Arr.sort(found, ByText);

const ruleNamed = (name: string): Option.Option<Rule> =>
  pipe(
    Rec.values(colocation().plugins ?? {}),
    Arr.findFirst((plugin) => "rules" in plugin),
    Option.flatMap(({ rules }) => Rec.get(rules, name)),
  );

const unread = (): never => {
  throw new Error("a structure rule takes no options");
};

const reportsOf =
  (name: string) =>
  (files: readonly string[], repository: Repository): Effect.Effect<readonly Found[]> =>
    Effect.gen(function* report() {
      const rule = yield* Effect.fromOption(ruleNamed(name));
      const found: Found[] = [];
      const checked = rule.check({
        ...repository,
        root: "/repository",
        files,
        settings: structure({ kinds: [moduleTree()] }).settings ?? {},
        get options() {
          return unread();
        },
        report: ({ file, message }) => {
          found.push({ file, message });
        },
      });
      if (Effect.isEffect(checked)) {
        yield* checked;
      }
      return inOrder(found);
    }).pipe(Effect.orDie);

/** @hime5 wism-rules.test.gravity.observe */
type Observe = (checkpoint: string, value: unknown) => void;

const observing = (found: Effect.Effect<unknown>, observe: Observe): Promise<void> =>
  Effect.runPromise(
    Effect.gen(function* observeFound() {
      const value = yield* found;
      observe(FINDINGS, value);
    }),
  );

const observed = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.findFirst(({ checkpoint }) => checkpoint === FINDINGS),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

const reached = (_plan: unknown, _trace: unknown, expected: readonly Found[]): readonly string[] =>
  pipe(
    [REPORTED],
    Arr.filter(() => Arr.isReadonlyArrayNonEmpty(expected)),
  );

const linkOf = (
  ends: Pick<Link, "from" | "file">,
  { form = "use", name }: Partial<Pick<Link, "form">> & Pick<Link, "name">,
): Link => ({
  ...ends,
  form,
  name,
  as: name,
  isTest: false,
});

const { first, second, third, fourth } = COMPONENTS;

const declaring = (file: string, components: readonly number[]): Plan["declared"] =>
  Arr.zipWith(NAMES, components, (name, component) => ({ file, name, component }));

const usedBelow = (): Plan => ({
  declared: declaring("src/m.ts", [first, second]),
  links: [
    linkOf({ from: "src/a/n.ts", file: "src/m.ts" }, { name: "part" }),
    linkOf({ from: "src/b/index.ts", file: "src/m.ts" }, { form: "pass as", name: "quota" }),
    linkOf({ from: "src/a/m.ts", file: "src/b/index.ts" }, { name: "quota" }),
  ],
});

const usedByNeighbour = (): Plan => ({
  declared: declaring("src/b/x/m.ts", [first, first]),
  links: [
    linkOf({ from: "src/b/index.ts", file: "src/b/x/m.ts" }, { form: "pass", name: "part" }),
    linkOf({ from: "src/a/m.ts", file: "src/b/index.ts" }, { name: "part" }),
  ],
});

const usedFurtherIn = (): Plan => ({
  declared: [...declaring("src/b/m.ts", [first]), ...declaring("src/b/x/m.ts", [first])],
  links: [
    linkOf({ from: "src/a/n.ts", file: "src/b/m.ts" }, { name: "part" }),
    linkOf({ from: "src/a/x/n.ts", file: "src/b/x/m.ts" }, { name: "part" }),
  ],
});

const usedByItself = (): Plan => ({
  declared: declaring("src/m.ts", [first, first]),
  links: [
    linkOf({ from: "src/a/n.ts", file: "src/m.ts" }, { name: "part" }),
    linkOf({ from: "src/a/m.ts", file: "src/m.ts" }, { form: "pass", name: "quota" }),
    linkOf({ from: "src/m.ts", file: "src/a/m.ts" }, { name: "quota" }),
  ],
});

const bridged = (names: readonly [string, string, string]) => (): Plan => {
  const [bridge, one, other] = names;
  return {
    declared: declaring("src/m.ts", [first, second, third, fourth]),
    links: [
      linkOf({ from: "src/n.ts", file: "src/m.ts" }, { name: one }),
      linkOf({ from: "src/index.ts", file: "src/m.ts" }, { name: other }),
      linkOf({ from: "src/n.ts", file: "src/m.ts" }, { name: bridge }),
      linkOf({ from: "src/index.ts", file: "src/m.ts" }, { name: bridge }),
      linkOf({ from: "bin/cli.ts", file: "src/m.ts" }, { name: DEFAULT }),
    ],
  };
};

const usedApart = (components: readonly number[]) => (): Plan => ({
  declared: declaring("src/m.ts", components),
  links: [
    linkOf({ from: "src/n.ts", file: "src/m.ts" }, { name: "part" }),
    linkOf({ from: "bin/cli.ts", file: "src/m.ts" }, { name: "quota" }),
  ],
});

oracleProperty({
  id: "wism-rules.colocation.symbols",
  owns: [
    "src/check-colocation/colocation.ts#checkColocation",
    "src/check-colocation/production/production.ts#productionOf",
  ],
  law: {
    statement:
      "Declarations of a file that is no entry file are reported when every production file that uses them, through any re-exports, sits below one directory inside the directory of the file. Declarations that share code are used together, and a file or package outside the sources uses what it names from the root of the sources.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: anyPlan,
    constructed: [
      { name: "two names used below through a namespace", enters: [REPORTED], build: usedBelow },
      { name: "a name that comes back", enters: [REPORTED], build: usedByItself },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: repositoryOf,
  model: (repository) => inOrder(pulledIn(repository)),
  reached,
  driver: (repository, observe) => observing(reportsOf("symbol-lca")(FILES, repository), observe),
  check: (_repository, observations, expected) =>
    differs(FINDINGS, "the declarations to move", observed(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism-rules.colocation.modules",
  owns: ["src/check-colocation/colocation.ts#checkColocation"],
  law: {
    statement:
      "A module is reported when all production files outside it that use its declarations sit below one directory that does not hold the module, unless moving a reported module around it brings it there.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: anyPlan,
    constructed: [
      { name: "a module that its neighbour uses", enters: [REPORTED], build: usedByNeighbour },
      { name: "a module to move further in", enters: [REPORTED], build: usedFurtherIn },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: repositoryOf,
  model: (repository) => inOrder(modulesIn(repository)),
  reached,
  driver: (repository, observe) => observing(reportsOf("module-lca")(FILES, repository), observe),
  check: (_repository, observations, expected) =>
    differs(FINDINGS, "the modules to move", observed(observations), expected) ?? pass,
});

oracleProperty({
  id: "wism-rules.colocation.groups",
  owns: ["src/check-colocation/colocation.ts#checkColocation"],
  law: {
    statement:
      "A file that is no entry file is reported when the declarations that stay in it fall into groups that share neither code nor, directly or through others, a file that uses them.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: anyPlan,
    constructed: [
      { name: "two names with a user each", enters: [REPORTED], build: usedApart([first, second]) },
      {
        name: "two groups that the first one joins",
        enters: [REPORTED],
        build: bridged(["part", "quota", "rest"]),
      },
      {
        name: "two groups that the last one joins",
        enters: [REPORTED],
        build: bridged(["rest", "part", "quota"]),
      },
      { name: "one group with two users", enters: [], build: usedApart([first, first]) },
    ],
    states: [REPORTED],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  resolve: repositoryOf,
  model: (repository) => inOrder(scatteredIn(repository)),
  reached,
  driver: (repository, observe) =>
    observing(reportsOf("cohesive-exports")(FILES, repository), observe),
  check: (_repository, observations, expected) =>
    differs(FINDINGS, "the files to split", observed(observations), expected) ?? pass,
});

/** @hime5 wism-rules.test.gravity.chain */
interface Chain {
  readonly names: Names;
  readonly isClosed: boolean;
}

/** @hime5 wism-rules.test.gravity.chains */
const CHAINS: readonly Chain[] = [
  { names: [{ name: "part", as: "part" }], isClosed: false },
  { names: [{ name: "part", as: "part" }], isClosed: true },
  { names: [{ name: EVERYTHING, as: EVERYTHING }], isClosed: false },
  { names: [{ name: EVERYTHING, as: EVERYTHING }], isClosed: true },
];

/** @hime5 wism-rules.test.gravity.length */
const LENGTH = 5000;

/** @hime5 wism-rules.test.gravity.links */
const LINKS: readonly string[] = Arr.makeBy(LENGTH, (index) => `src/b/link${String(index)}.ts`);

const chained = ({ names, isClosed }: Chain): Repository => {
  const [start = "", ...others] = LINKS;
  const end = pipe(
    LINKS,
    Arr.last,
    Option.getOrElse(() => start),
  );
  return {
    exports: { "src/m.ts": { part: 0 } },
    tests: [],
    edges: [
      importOf(start, "src/m.ts", names),
      ...Arr.zipWith(others, LINKS, (link, before) => importOf(link, before, names)),
      ...pipe(
        [importOf(start, end, names)],
        Arr.filter(() => isClosed),
      ),
      importOf("src/a/x/m.ts", end, [{ name: "part" }]),
    ],
  };
};

oracleProperty({
  id: "wism-rules.colocation.long-chains",
  owns: ["src/check-colocation/colocation.ts#checkColocation"],
  law: {
    statement:
      "A declaration is used by the file at the end of thousands of re-exports, whether they name it or not and whether or not they close a cycle.",
    authority: AUTHORITY,
    limits: "Four chains of five thousand files in one directory.",
  },
  histories: { enumerated: CHAINS },
  model: () => [
    {
      file: "src/m.ts",
      message: "declares part, used only inside src/a/x. Move that code there.",
    },
  ],
  driver: (chain: Chain, observe) =>
    observing(reportsOf("symbol-lca")([...FILES, ...LINKS], chained(chain)), observe),
  check: (_chain, observations, expected) =>
    differs(FINDINGS, "the declaration", observed(observations), expected) ?? pass,
});
