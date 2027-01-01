import { once } from "@r_masseater/quinvaro";
import { definePlugin, defineRule } from "@r_masseater/wism";
import type { wism } from "@r_masseater/wism";
import {
  Array as Arr,
  Effect,
  Formatter,
  Option,
  Predicate,
  Record as Rec,
  Result,
  Schema,
  Struct,
  pipe,
} from "effect";

import { checkColocation } from "./check-colocation/index.ts";
import { checkModules } from "./check-modules/index.ts";
import { checkPlacement } from "./check-placement/index.ts";
import type { Finding } from "./finding.ts";
import { distinct } from "./finding.ts";
import type { Graph } from "./graph.ts";
import { KindSchema } from "./kind/index.ts";
import type { Kind } from "./kind/index.ts";
import { makeLayout } from "./layout/index.ts";

type WismSettings = ReturnType<typeof wism>["settings"]["Type"];

/** @hime5 wism-rules.plugin.name */
const PLUGIN_NAME = "structure";

/** @hime5 wism-rules.plugin.structure-descriptions */
const STRUCTURE = {
  placement: "Each file sits where its kind allows",
  "layered-tree": "A module tree has no directory named after a layer or a role",
  "outside-kinds": "Each TypeScript, JavaScript and Rust file is covered by a kind",
  "public-api": "Other modules are used through their entry file",
  "wildcard-export": "An entry file names what it exports",
  "module-cycle": "Modules of one directory do not import each other in a cycle",
} as const;

/** @hime5 wism-rules.plugin.colocation-descriptions */
const COLOCATION = {
  "crowded-module": "A directory holds few files directly",
  "entry-reexport-only": "The entry file of a module only exports again what its files declare",
  "no-ancestor-entry-import": "No file imports the entry file of a directory around it",
  "module-lca": "A module sits beside the code that uses it",
  "symbol-lca": "A declaration that only a deeper directory uses sits in that directory",
  "cohesive-exports": "The exports of a file share code or a file that uses them",
  "colocated-test": "A test sits beside what it tests",
} as const;

type Findings<Name extends string> = Readonly<Record<Name, readonly Finding[]>>;

/** @hime5 wism-rules.plugin.structure-options */
interface StructureOptions {
  readonly kinds: readonly Kind[];
  readonly ignores?: readonly string[];
}

/** @hime5 wism-rules.plugin.structure-settings */
const StructureSettings = Schema.Struct({ kinds: Schema.Record(Schema.String, KindSchema) });

const decodeSettings = Schema.decodeUnknownResult(StructureSettings, { onExcessProperty: "error" });

const kindsOf = (settings: Graph["settings"]): Result.Result<readonly Kind[], string> =>
  pipe(
    Rec.get(settings, PLUGIN_NAME),
    Option.getOrElse(() => ({ kinds: {} })),
    decodeSettings,
    Result.mapBoth({
      onFailure: ({ message }) => message,
      onSuccess: ({ kinds }) => Rec.values(kinds),
    }),
  );

/** @hime5 wism-rules.plugin.analysis */
interface Analysis {
  readonly structure: () => Findings<keyof typeof STRUCTURE>;
  readonly colocation: () => Result.Result<Findings<keyof typeof COLOCATION>, string>;
}

const hasModuleTree = (kinds: readonly Kind[]): boolean =>
  pipe(
    kinds,
    Arr.some(({ tree }) => Predicate.isNotUndefined(tree)),
  );

/** @hime5 wism-rules.plugin.no-module-tree */
const NO_MODULE_TREE =
  "no kind has a module tree. Put structure() with a moduleTree() next to colocation() in extends.";

const analyze = (graph: Graph): Result.Result<Analysis, string> =>
  pipe(
    kindsOf(graph.settings),
    Result.flatMap((kinds) =>
      pipe(
        makeLayout(kinds)(graph.files),
        Result.map((layout) => ({
          structure: once(() => ({ ...checkPlacement(layout), ...checkModules(graph)(layout) })),
          colocation: once(() =>
            pipe(
              Result.liftPredicate(kinds, hasModuleTree, () => NO_MODULE_TREE),
              Result.map(() => checkColocation(graph)(layout)),
            ),
          ),
        })),
      ),
    ),
  );

/** @hime5 wism-rules.plugin.analyses */
const ANALYSES = new WeakMap<Graph["edges"], ReturnType<typeof analyze>>();

const ruleOf = (
  description: string,
  findingsIn: (analysis: Analysis) => Result.Result<readonly Finding[], string>,
): ReturnType<typeof defineRule> =>
  defineRule({
    meta: { description },
    check: (context) =>
      Result.match(
        pipe(
          ANALYSES.getOrInsertComputed(context.edges, () => analyze(context)),
          Result.flatMap(findingsIn),
        ),
        {
          onFailure: Effect.fail,
          onSuccess: (findings) =>
            Effect.sync(() => {
              for (const finding of distinct(findings)) {
                context.report(finding);
              }
            }),
        },
      ),
  });

/** @hime5 wism-rules.plugin.plugin */
const PLUGIN = definePlugin({
  rules: {
    ...pipe(
      STRUCTURE,
      Rec.map((description, name) =>
        ruleOf(description, ({ structure: found }) => Result.succeed(found()[name])),
      ),
    ),
    ...pipe(
      COLOCATION,
      Rec.map((description, name) =>
        ruleOf(description, ({ colocation: found }) => pipe(found(), Result.map(Struct.get(name)))),
      ),
    ),
  },
});

const asErrors = (
  descriptions: Readonly<Record<string, string>>,
): NonNullable<WismSettings["rules"]> =>
  pipe(
    descriptions,
    Rec.mapEntries((_description, rule) => [`${PLUGIN_NAME}/${rule}`, "error"] as const),
  );

export const structure = ({ kinds, ...options }: StructureOptions): WismSettings => ({
  plugins: { [PLUGIN_NAME]: PLUGIN },
  settings: {
    [PLUGIN_NAME]: { kinds: Rec.fromIterableBy(kinds, (kind) => Formatter.format(kind)) },
  },
  rules: asErrors(STRUCTURE),
  ...Struct.pick(options, ["ignores"]),
});

export const colocation = (): WismSettings => ({
  plugins: { [PLUGIN_NAME]: PLUGIN },
  rules: asErrors(COLOCATION),
});
