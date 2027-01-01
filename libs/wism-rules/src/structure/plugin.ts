import { definePlugin, defineRule } from "@r_masseater/wism";
import type { wism } from "@r_masseater/wism";
import { Effect, Formatter, Option, Record as Rec, Result, Schema, Struct, pipe } from "effect";

import { checkModules } from "#/check-modules/index.ts";
import { checkPlacement } from "#/check-placement/index.ts";
import type { Finding } from "#/finding.ts";
import { distinct } from "#/finding.ts";
import type { Graph } from "#/graph.ts";
import { KindSchema } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

type WismSettings = ReturnType<typeof wism>["settings"]["Type"];

/** @hime5 wism-rules.plugin.name */
const PLUGIN_NAME = "structure";

/** @hime5 wism-rules.plugin.descriptions */
const DESCRIPTIONS = {
  placement: "Each file sits where its kind allows",
  "layered-tree": "A module tree has no directory named after a layer",
  "outside-kinds": "Each TypeScript, JavaScript and Rust file is covered by a kind",
  "public-api": "Other modules are used through their entry file",
  "wildcard-export": "An entry file names what it exports",
  "module-cycle": "Modules of one directory do not import each other in a cycle",
} as const;

type RuleName = keyof typeof DESCRIPTIONS;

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
type Analysis = Result.Result<Readonly<Record<RuleName, readonly Finding[]>>, string>;

const analyze = (graph: Graph): Analysis =>
  pipe(
    kindsOf(graph.settings),
    Result.flatMap((kinds) => makeLayout(kinds)(graph.files)),
    Result.map((layout) => ({ ...checkPlacement(layout), ...checkModules(graph)(layout) })),
  );

/** @hime5 wism-rules.plugin.analyses */
const ANALYSES = new WeakMap<Graph["edges"], Analysis>();

const ruleOf = (description: string, name: RuleName): ReturnType<typeof defineRule> =>
  defineRule({
    meta: { description },
    check: (context) =>
      Result.match(
        ANALYSES.getOrInsertComputed(context.edges, () => analyze(context)),
        {
          onFailure: Effect.fail,
          onSuccess: (findings) =>
            Effect.sync(() => {
              for (const finding of distinct(findings[name])) {
                context.report(finding);
              }
            }),
        },
      ),
  });

/** @hime5 wism-rules.plugin.plugin */
const PLUGIN = definePlugin({ rules: pipe(DESCRIPTIONS, Rec.map(ruleOf)) });

/** @hime5 wism-rules.plugin.rules */
const RULES = pipe(
  DESCRIPTIONS,
  Rec.mapEntries((_description, rule) => [`${PLUGIN_NAME}/${rule}`, "error"] as const),
);

export const structure = ({ kinds, ...options }: StructureOptions): WismSettings => ({
  plugins: { [PLUGIN_NAME]: PLUGIN },
  settings: {
    [PLUGIN_NAME]: { kinds: Rec.fromIterableBy(kinds, (kind) => Formatter.format(kind)) },
  },
  rules: RULES,
  ...Struct.pick(options, ["ignores"]),
});
