import { Option } from "effect";

import { MARKERS } from "./types.ts";
import type { Kind, Language, Layers, Placement } from "./types.ts";

/**
 * Name of the layout that splits a workspace into app, features and shared layers.
 * @hime5 wism.kind-presets.vertical-slice-architecture
 */
export const VERTICAL_SLICE_ARCHITECTURE = "vertical-slice-architecture";

/**
 * Name of the layout where each module is a directory with its own entry.
 * @hime5 wism.kind-presets.module-tree
 */
export const MODULE_TREE = "module-tree";

/**
 * Layers of the vertical slice layout, from the top down.
 * @hime5 wism.kind-presets.slice-layers
 */
export const SLICE_LAYERS: readonly string[] = ["app", "features", "shared"];

/**
 * Layer names of Feature-Sliced Design, refused inside a module tree.
 * @hime5 wism.kind-presets.feature-sliced-layers
 */
const FEATURE_SLICED_LAYERS: readonly string[] = [
  "app",
  "processes",
  "pages",
  "widgets",
  "features",
  "entities",
  "shared",
];

/**
 * Globs of script files, whose placement is checked.
 * @hime5 wism.kind-presets.scripts
 */
const SCRIPTS: readonly string[] = ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"];

/**
 * Globs of Rust files, whose placement is checked.
 * @hime5 wism.kind-presets.rust
 */
const RUST: readonly string[] = ["**/*.rs"];

/**
 * Globs of tests and fixtures, which do not count toward a crowded directory.
 * @hime5 wism.kind-presets.tests
 */
const TESTS: readonly string[] = ["**/*.test.*", "**/*.test.*.*", "**/fixtures/**"];

/**
 * Most files a feature directory may hold before it must be split.
 * @hime5 wism.kind-presets.most-files
 */
const MOST_FILES = 40;

/**
 * How a layout preset is adjusted: which paths it covers, the language and the source directory.
 */
export interface PresetOptions {
  readonly paths?: readonly string[];
  readonly language?: Language;
  readonly dir?: string;
}

/** Carries the paths a preset covers into its kind. */
const pathsOf = ({ paths }: PresetOptions): Pick<Kind, "paths"> =>
  Option.match(Option.fromUndefinedOr(paths), {
    onNone: () => ({}),
    onSome: (value) => ({ paths: value }),
  });

/** Requires script modules to sit under src, allowing only config and entry files outside. */
const scriptPlacement = (where: string): Placement => ({
  files: SCRIPTS,
  allow: ["src/**", "bin/**", "*.config.{ts,mts,js,mjs}", "alchemy.*.ts", "*.d.{ts,mts,cts}"],
  message: `sits outside src/. Put every module of a workspace under src/ ${where}; only bin/, *.config.ts, alchemy.*.ts and *.d.ts may stay at the workspace root.`,
});

/**
 * Requires Rust modules to sit under src, allowing only build scripts, benches and tests outside.
 */
const rustPlacement = (where: string): Placement => ({
  files: RUST,
  allow: ["src/**", "build.rs", "benches/**", "tests/**"],
  message: `sits outside src/. Put every module of a crate under src/ ${where}; only build.rs, benches/ and tests/ may stay outside.`,
});

/** Tells whether a preset is for Rust. */
const isRust = ({ language }: PresetOptions): boolean => language === "rust";

/** Picks the value for a preset's language, TypeScript by default. */
const byLanguage = <Value>(
  options: PresetOptions,
  values: Readonly<Record<Language, Value>>,
): Value => values[options.language ?? "typescript"];

/** Finds the manifest file that marks a workspace of a preset's language. */
const markerOf = (options: PresetOptions): string => byLanguage(options, MARKERS);

/** Builds the placement rule for a preset's language. */
const placementOf = (options: PresetOptions, where: string): Placement =>
  byLanguage(options, { rust: rustPlacement, typescript: scriptPlacement })(where);

/**
 * Layers whose directories may not hold too many files, leaving tests out.
 * @hime5 wism.kind-presets.crowded
 */
const crowded: Layers["crowded"] = {
  layers: ["app", "features"],
  most: MOST_FILES,
  ignored: TESTS,
};

/** Builds the layer settings of the vertical slice layout. */
const sliceLayers = (options: PresetOptions): Layers => {
  const base = {
    dir: "src",
    order: SLICE_LAYERS,
    sliced: ["features"],
    segmented: ["shared"],
    crowded,
  };
  if (isRust(options)) {
    return { ...base, files: RUST, loose: ["lib.rs", "main.rs", "bin/**"], moduleFiles: true };
  }
  return {
    ...base,
    files: SCRIPTS,
    entries: ["index.*", "*.server.*"],
    open: ["shared/lib/**", "shared/ui/**"],
  };
};

/** Describes the vertical slice layout that apps use. */
export const verticalSliceArchitecture = (options: PresetOptions = {}): Kind => ({
  name: VERTICAL_SLICE_ARCHITECTURE,
  marker: markerOf(options),
  ...pathsOf(options),
  placements: [placementOf(options, "in the app, features or shared layer")],
  layers: sliceLayers(options),
});

/**
 * Default source directory of a module tree.
 * @hime5 wism.kind-presets.source
 */
const SOURCE = "src";

/** Requires modules to sit under src when the module tree lives there. */
const treePlacements = (options: PresetOptions): Pick<Kind, "placements"> => {
  if ((options.dir ?? SOURCE) !== SOURCE) {
    return {};
  }
  return {
    placements: [placementOf(options, "as a module")],
  };
};

/** Describes the module tree layout that libraries use. */
export const moduleTree = (options: PresetOptions = {}): Kind => {
  const dir = options.dir ?? SOURCE;
  return {
    name: MODULE_TREE,
    marker: markerOf(options),
    ...pathsOf(options),
    ...treePlacements(options),
    tree: byLanguage(options, {
      rust: {
        dir,
        files: RUST,
        entries: ["mod.rs"],
        language: "rust",
        layerNames: FEATURE_SLICED_LAYERS,
      },
      typescript: {
        dir,
        files: SCRIPTS,
        entries: ["index.*"],
        language: "typescript",
        layerNames: FEATURE_SLICED_LAYERS,
      },
    }),
  };
};

/** Describes the layout of a skill directory. */
export const skill = (options: PresetOptions = {}): Kind => ({
  name: "skill",
  marker: "SKILL.md",
  ...pathsOf(options),
  placements: [
    {
      files: ["**"],
      allow: ["SKILL.md", "usecases/**", "references/**", "scripts/**", "assets/**"],
      message:
        "is not part of an Agent Skill's layout. A skill holds SKILL.md, usecases/, references/, scripts/ and assets/.",
    },
  ],
});
