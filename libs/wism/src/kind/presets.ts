import { Option } from "effect";

import { MARKERS } from "./types.ts";
import type { Kind, Language, Placement } from "./types.ts";

/** @hime5 wism.kind-presets.module-tree */
export const MODULE_TREE = "module-tree";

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

/** @hime5 wism.kind-presets.preset-options */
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

/** @hime5 wism.kind-presets.script-placement */
const SCRIPT_PLACEMENT: Placement = {
  files: SCRIPTS,
  allow: ["src/**", "bin/**", "*.config.{ts,mts,js,mjs}", "alchemy.*.ts", "*.d.{ts,mts,cts}"],
  message:
    "sits outside src/. Put every module of a workspace under src/ as a module; only bin/, *.config.ts, alchemy.*.ts and *.d.ts may stay at the workspace root.",
};

/** @hime5 wism.kind-presets.rust-placement */
const RUST_PLACEMENT: Placement = {
  files: RUST,
  allow: ["src/**", "build.rs", "benches/**", "tests/**"],
  message:
    "sits outside src/. Put every module of a crate under src/ as a module; only build.rs, benches/ and tests/ may stay outside.",
};

const byLanguage = <Value>(
  options: PresetOptions,
  values: Readonly<Record<Language, Value>>,
): Value => values[options.language ?? "typescript"];

const markerOf = (options: PresetOptions): string => byLanguage(options, MARKERS);

/** @hime5 wism.kind-presets.source */
const SOURCE = "src";

const treePlacements = (options: PresetOptions): Pick<Kind, "placements"> => {
  if ((options.dir ?? SOURCE) !== SOURCE) {
    return {};
  }
  return {
    placements: [byLanguage(options, { rust: RUST_PLACEMENT, typescript: SCRIPT_PLACEMENT })],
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
