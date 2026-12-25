import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { definePlugin, defineRule } from "@r_masseater/wism";
import type { wism } from "@r_masseater/wism";
import { Array as Arr, Formatter, Option, Record as Rec, Result, Schema, pipe } from "effect";

import { LINK_TARGET, PUBLIC_API, WILDCARD_EXPORT, checkImports } from "#/check-imports/index.ts";
import { MODULE_CYCLE, checkModules } from "#/check-modules/index.ts";
import { LAYERED_TREE, PLACEMENT, checkPlacement } from "#/check-placement/index.ts";
import { distinct } from "#/finding.ts";
import type { Finding } from "#/finding.ts";
import { KindSchema } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";

type RuleEntry = NonNullable<
  Parameters<ReturnType<typeof defineLinter>["check"]>[0]["settings"]["rules"]
>[string];

type WismSettings = ReturnType<typeof wism>["settings"]["Type"];

type Rule = Parameters<typeof defineRule>[0];

type RuleContext = Parameters<Rule["check"]>[0];

/** @hime5 wism.preset.structure-plugin */
export const STRUCTURE_PLUGIN = "structure";

/** @hime5 wism.preset.descriptions */
const DESCRIPTIONS: Readonly<Record<string, string>> = {
  [PLACEMENT]: "Each file sits where its kind allows",
  [LAYERED_TREE]: "A module tree has no directory named after a layer",
  [PUBLIC_API]: "Other modules are used through their entry file",
  [WILDCARD_EXPORT]: "An entry file names what it exports",
  [MODULE_CYCLE]: "Modules of one directory do not import each other in a cycle",
  [LINK_TARGET]: "A Markdown link points at a tracked file",
};

/** @hime5 wism.preset.error */
const ERROR: RuleEntry = "error";

/** @hime5 wism.preset.presets */
export const PRESETS = {
  entries: [PUBLIC_API, WILDCARD_EXPORT],
  cycles: [MODULE_CYCLE],
  placement: [PLACEMENT, LAYERED_TREE],
  links: [LINK_TARGET],
} as const satisfies Readonly<Record<string, readonly string[]>>;

type PresetName = keyof typeof PRESETS;

/** @hime5 wism.preset.all */
const ALL: readonly PresetName[] = ["entries", "cycles", "placement", "links"];

/** @hime5 wism.preset.structure-options */
interface StructureOptions {
  readonly kinds: readonly Kind[];
  readonly presets?: readonly PresetName[];
  readonly ignores?: readonly string[];
}

/** @hime5 wism.preset.grouped */
type Grouped = Readonly<Record<string, readonly Finding[]>>;

/** @hime5 wism.preset.structure-settings */
const StructureSettings = Schema.Struct({ kinds: Schema.Record(Schema.String, KindSchema) });

const decodeSettings = Schema.decodeUnknownResult(StructureSettings);

const kindsOf = (settings: RuleContext["settings"]): readonly Kind[] =>
  pipe(
    Rec.get(settings, STRUCTURE_PLUGIN),
    Option.map((given) => Result.getOrThrow(decodeSettings(given))),
    Option.match({ onNone: () => [], onSome: ({ kinds }) => Rec.values(kinds) }),
  );

/** @hime5 wism.preset.analyses */
const ANALYSES = new WeakMap<RuleContext["edges"], Grouped>();

const analyze = (context: RuleContext): Grouped => {
  const layout = makeLayout(kindsOf(context.settings))(context.files);
  const found = distinct([
    ...checkPlacement(layout),
    ...checkImports(context.edges)(layout),
    ...checkModules(context)(layout),
  ]);
  return Arr.groupBy(found, ({ rule }) => rule);
};

const ruleOf = (description: string, name: string): Rule =>
  defineRule({
    meta: { description },
    check: (context) => {
      const grouped = ANALYSES.getOrInsertComputed(context.edges, () => analyze(context));
      for (const { path, line, column, message } of grouped[name] ?? []) {
        context.report({ path, line, column, message });
      }
    },
  });

/** @hime5 wism.preset.structure */
const STRUCTURE = definePlugin({ rules: pipe(DESCRIPTIONS, Rec.map(ruleOf)) });

const rulesOf = (presets: readonly PresetName[]): Readonly<Record<string, RuleEntry>> =>
  pipe(
    presets,
    Arr.flatMap((name): readonly string[] => PRESETS[name]),
    Arr.dedupe,
    Arr.map((rule) => [`${STRUCTURE_PLUGIN}/${rule}`, ERROR] as const),
    Rec.fromEntries,
  );

export const structure = ({ kinds, presets = ALL, ignores }: StructureOptions): WismSettings => ({
  plugins: { [STRUCTURE_PLUGIN]: STRUCTURE },
  settings: {
    [STRUCTURE_PLUGIN]: { kinds: Rec.fromIterableBy(kinds, (kind) => Formatter.format(kind)) },
  },
  rules: rulesOf(presets),
  ...Option.match(Option.fromNullishOr(ignores), {
    onNone: () => ({}),
    onSome: (value) => ({ ignores: value }),
  }),
});
