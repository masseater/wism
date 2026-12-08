import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import {
  CROSS_SLICE,
  LAYER_IMPORT,
  LINK_TARGET,
  PUBLIC_API,
  WILDCARD_EXPORT,
  checkImports,
} from "#/check-imports/index.ts";
import { MODULE_CYCLE, checkModules } from "#/check-modules/index.ts";
import {
  CROWDED_SLICE,
  LAYERED_TREE,
  LAYER_NAME,
  LOOSE_FILE,
  PLACEMENT,
  checkPlacement,
} from "#/check-placement/index.ts";
import type { GraphEdge, Plugin, Rule, RuleEntry, WismConfig } from "#/config/index.ts";
import type { Finding } from "#/finding.ts";
import type { Kind } from "#/kind/index.ts";
import { makeLayout } from "#/layout/index.ts";
import { definePlugin, defineRule } from "#/rule/index.ts";

/**
 * Name the structure rules are registered under.
 * @hime5 wism.preset.structure-plugin
 */
export const STRUCTURE_PLUGIN = "structure";

/**
 * What each structure rule requires, shown with its findings.
 * @hime5 wism.preset.descriptions
 */
const DESCRIPTIONS: Readonly<Record<string, string>> = {
  [PLACEMENT]: "Each file sits where its kind allows",
  [LOOSE_FILE]: "No module sits directly in the layers directory",
  [LAYERED_TREE]: "A module tree has no directory named after a layer",
  [LAYER_NAME]: "Each directory under the layers directory is a layer",
  [LAYER_IMPORT]: "A layer only uses the layers below it",
  [CROSS_SLICE]: "Slices of one layer do not use each other",
  [CROWDED_SLICE]: "No slice or app layer holds most of the modules",
  [PUBLIC_API]: "Other slices and modules are used through their entry file",
  [WILDCARD_EXPORT]: "An entry file names what it exports",
  [MODULE_CYCLE]: "Modules of one directory do not import each other in a cycle",
  [LINK_TARGET]: "A Markdown link points at a tracked file",
};

/**
 * Severity every structure rule runs at.
 * @hime5 wism.preset.error
 */
const ERROR: RuleEntry = "error";

/**
 * Groups of structure rules that a repository turns on together.
 * @hime5 wism.preset.presets
 */
export const PRESETS = {
  layers: [LAYER_NAME, LOOSE_FILE, LAYER_IMPORT, LAYERED_TREE],
  slices: [CROSS_SLICE, CROWDED_SLICE],
  entries: [PUBLIC_API, WILDCARD_EXPORT],
  cycles: [MODULE_CYCLE],
  placement: [PLACEMENT],
  links: [LINK_TARGET],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** Name of a group of structure rules. */
export type PresetName = keyof typeof PRESETS;

/**
 * Every group of structure rules, the default.
 * @hime5 wism.preset.all
 */
const ALL: readonly PresetName[] = ["layers", "slices", "entries", "cycles", "placement", "links"];

/** How a repository sets up the structure rules: its kinds of directories, groups and ignores. */
export interface StructureOptions {
  readonly kinds: readonly Kind[];
  readonly presets?: readonly PresetName[];
  readonly ignores?: readonly string[];
}

/** Structure findings grouped by rule. */
type Grouped = Readonly<Record<string, readonly Finding[]>>;

/** Computes every structure finding once per set of files and reuses it for each rule. */
const analyze = (
  kinds: readonly Kind[],
): ((files: readonly string[], edges: readonly GraphEdge[]) => Grouped) => {
  const cache = new WeakMap<readonly string[], Grouped>();
  const compute = (files: readonly string[], edges: readonly GraphEdge[]): Grouped => {
    const layout = makeLayout(kinds)(files);
    const grouped = Arr.groupBy(
      [...checkPlacement(layout), ...checkImports(edges)(layout), ...checkModules(edges)(layout)],
      ({ rule }) => rule,
    );
    cache.set(files, grouped);
    return grouped;
  };
  return (files, edges) =>
    Option.getOrElse(Option.fromNullishOr(cache.get(files)), () => compute(files, edges));
};

/** Builds the plugin whose rules report the structure findings. */
export const structurePlugin = (kinds: readonly Kind[]): Plugin => {
  const findings = analyze(kinds);
  const ruleOf = (description: string, name: string): Rule =>
    defineRule({
      meta: { description },
      check: ({ files, edges, report }) => {
        for (const { path, line, column, message } of findings(files, edges)[name] ?? []) {
          report({ path, line, column, message });
        }
      },
    });
  return definePlugin({ rules: pipe(DESCRIPTIONS, Rec.map(ruleOf)) });
};

/** Turns groups of structure rules into the rule settings that enable them. */
const rulesOf = (presets: readonly PresetName[]): Readonly<Record<string, RuleEntry>> =>
  pipe(
    presets,
    Arr.flatMap((name): readonly string[] => PRESETS[name]),
    Arr.dedupe,
    Arr.map((rule) => [`${STRUCTURE_PLUGIN}/${rule}`, ERROR] as const),
    Rec.fromEntries,
  );

/** Builds the wism config that checks a repository's layout. */
export const structure = ({ kinds, presets = ALL, ignores }: StructureOptions): WismConfig => ({
  plugins: { [STRUCTURE_PLUGIN]: structurePlugin(kinds) },
  rules: rulesOf(presets),
  ...Option.match(Option.fromNullishOr(ignores), {
    onNone: () => ({}),
    onSome: (value) => ({ ignores: value }),
  }),
});
