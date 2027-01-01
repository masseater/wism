import { SKILL_FILE } from "@r_masseater/glossary";
import { Array as Arr, Struct, pipe } from "effect";

import { CONFIG_FILES, MARKERS, SOURCE, SOURCE_EXTENSIONS } from "./types.ts";
import type { Kind, Language, Placement, TreeDirectory } from "./types.ts";

/** @hime5 wism-rules.kind-official.kind-options */
interface KindOptions {
  readonly paths?: readonly string[];
}

/** @hime5 wism-rules.kind-official.module-tree-options */
interface ModuleTreeOptions extends KindOptions {
  readonly language?: Language;
  readonly dir?: TreeDirectory;
}

/** @hime5 wism-rules.kind-official.source-layouts */
const SOURCE_LAYOUTS: Readonly<Record<Language, Pick<Placement, "allow" | "message">>> = {
  typescript: {
    allow: ["src/**", "bin/**", "plugin.ts", CONFIG_FILES, "alchemy.*.ts", "*.d.{ts,mts,cts}"],
    message:
      "sits outside src/. Put every module of a workspace under src/ as a module; only bin/, plugin.ts, *.config.ts, alchemy.*.ts and *.d.ts may stay at the workspace root.",
  },
  rust: {
    allow: ["src/**", "build.rs", "benches/**", "tests/**"],
    message:
      "sits outside src/. Put every module of a crate under src/ as a module; only build.rs, benches/ and tests/ may stay outside.",
  },
};

const sourcePlacement = (language: Language): Placement => ({
  files: pipe(
    SOURCE_EXTENSIONS[language],
    Arr.map((extension) => `**/*${extension}`),
  ),
  ...SOURCE_LAYOUTS[language],
});

export const moduleTree = ({
  language = "typescript",
  dir = SOURCE,
  ...options
}: ModuleTreeOptions = {}): Kind => {
  const tree: Kind = {
    name: "module-tree",
    marker: MARKERS[language],
    ...Struct.pick(options, ["paths"]),
    tree: { language, dir },
  };
  if (dir === SOURCE) {
    return { ...tree, placements: [sourcePlacement(language)] };
  }
  return tree;
};

export const skill = (options: KindOptions = {}): Kind => ({
  name: "skill",
  marker: SKILL_FILE,
  ...Struct.pick(options, ["paths"]),
  placements: [
    {
      files: ["**"],
      allow: [SKILL_FILE, "usecases/**", "references/**", "scripts/**", "assets/**", "evals/**"],
      message: `is not part of an Agent Skill's layout. A skill holds ${SKILL_FILE}, usecases/, references/, scripts/, assets/ and evals/.`,
    },
  ],
});
