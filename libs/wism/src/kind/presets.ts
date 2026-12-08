import { Option } from "effect";

import { MARKERS } from "./types.ts";
import type { Kind, Language, Layers, Placement } from "./types.ts";

/** @hime5 wism.kind-presets.vertical-slice-architecture */
export const VERTICAL_SLICE_ARCHITECTURE = "vertical-slice-architecture";

/** @hime5 wism.kind-presets.module-tree */
export const MODULE_TREE = "module-tree";

/** @hime5 wism.kind-presets.slice-layers */
export const SLICE_LAYERS: readonly string[] = ["app", "features", "shared"];

/** @hime5 wism.kind-presets.feature-sliced-layers */
const FEATURE_SLICED_LAYERS: readonly string[] = [
  "app",
  "processes",
  "pages",
  "widgets",
  "features",
  "entities",
  "shared",
];

/** @hime5 wism.kind-presets.scripts */
const SCRIPTS: readonly string[] = ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"];

/** @hime5 wism.kind-presets.rust */
const RUST: readonly string[] = ["**/*.rs"];

/** @hime5 wism.kind-presets.tests */
const TESTS: readonly string[] = ["**/*.test.*", "**/*.test.*.*", "**/fixtures/**"];

/** @hime5 wism.kind-presets.most-files */
const MOST_FILES = 40;

export interface PresetOptions {
  readonly paths?: readonly string[];
  readonly language?: Language;
  readonly dir?: string;
}

const pathsOf = ({ paths }: PresetOptions): Pick<Kind, "paths"> =>
  Option.match(Option.fromUndefinedOr(paths), {
    onNone: () => ({}),
    onSome: (value) => ({ paths: value }),
  });

const scriptPlacement = (where: string): Placement => ({
  files: SCRIPTS,
  allow: ["src/**", "bin/**", "*.config.{ts,mts,js,mjs}", "alchemy.*.ts", "*.d.{ts,mts,cts}"],
  message: `sits outside src/. Put every module of a workspace under src/ ${where}; only bin/, *.config.ts, alchemy.*.ts and *.d.ts may stay at the workspace root.`,
});

const rustPlacement = (where: string): Placement => ({
  files: RUST,
  allow: ["src/**", "build.rs", "benches/**", "tests/**"],
  message: `sits outside src/. Put every module of a crate under src/ ${where}; only build.rs, benches/ and tests/ may stay outside.`,
});

const isRust = ({ language }: PresetOptions): boolean => language === "rust";

const byLanguage = <Value>(
  options: PresetOptions,
  values: Readonly<Record<Language, Value>>,
): Value => values[options.language ?? "typescript"];

const markerOf = (options: PresetOptions): string => byLanguage(options, MARKERS);

const placementOf = (options: PresetOptions, where: string): Placement =>
  byLanguage(options, { rust: rustPlacement, typescript: scriptPlacement })(where);

/** @hime5 wism.kind-presets.crowded */
const crowded: Layers["crowded"] = {
  layers: ["app", "features"],
  most: MOST_FILES,
  ignored: TESTS,
};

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

export const verticalSliceArchitecture = (options: PresetOptions = {}): Kind => ({
  name: VERTICAL_SLICE_ARCHITECTURE,
  marker: markerOf(options),
  ...pathsOf(options),
  placements: [placementOf(options, "in the app, features or shared layer")],
  layers: sliceLayers(options),
});

/** @hime5 wism.kind-presets.source */
const SOURCE = "src";

const treePlacements = (options: PresetOptions): Pick<Kind, "placements"> => {
  if ((options.dir ?? SOURCE) !== SOURCE) {
    return {};
  }
  return {
    placements: [placementOf(options, "as a module")],
  };
};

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
