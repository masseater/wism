import { SKILL_FILE } from "@r_masseater/glossary";
import { Array as Arr, Struct, pipe } from "effect";

import { SOURCE } from "./module-path.ts";
import { CONFIG_FILES, MARKERS, SOURCE_EXTENSIONS } from "./types.ts";
import type { Kind, Language, Placement } from "./types.ts";

/** @hime5 wism-rules.kind-official.kind-options */
interface KindOptions {
  readonly paths?: readonly string[];
}

/** @hime5 wism-rules.kind-official.module-tree-options */
interface ModuleTreeOptions extends KindOptions {
  readonly language?: Language;
  readonly dir?: string;
  readonly rootFiles?: readonly string[];
}

/** @hime5 wism-rules.kind-official.source-layout */
interface SourceLayout {
  readonly allow: readonly string[];
  readonly message: (rootFiles: string) => string;
}

/** @hime5 wism-rules.kind-official.source-layouts */
const SOURCE_LAYOUTS: Readonly<Record<Language, SourceLayout>> = {
  typescript: {
    allow: ["src/**", "bin/**", CONFIG_FILES, "alchemy.*.ts", "*.d.{ts,mts,cts}"],
    message: (rootFiles) =>
      `sits outside src/. Put every module of a workspace under src/ as a module; only ${rootFiles}bin/, *.config.ts, alchemy.*.ts and *.d.ts may stay at the workspace root.`,
  },
  rust: {
    allow: ["src/**", "build.rs", "benches/**", "tests/**"],
    message: (rootFiles) =>
      `sits outside src/. Put every module of a crate under src/ as a module; only ${rootFiles}build.rs, benches/ and tests/ may stay outside.`,
  },
};

const sourcePlacement = (language: Language, rootFiles: readonly string[]): Placement => {
  const { allow, message } = SOURCE_LAYOUTS[language];
  const named = pipe(
    rootFiles,
    Arr.map((file) => `${file}, `),
    Arr.join(""),
  );
  return {
    files: pipe(
      SOURCE_EXTENSIONS[language],
      Arr.map((extension) => `**/*${extension}`),
    ),
    allow: [...allow, ...rootFiles],
    message: message(named),
  };
};

export const moduleTree = ({
  language = "typescript",
  dir = SOURCE,
  rootFiles = [],
  ...options
}: ModuleTreeOptions = {}): Kind => {
  const tree: Kind = {
    name: "module-tree",
    marker: MARKERS[language],
    ...Struct.pick(options, ["paths"]),
    tree: { language, dir },
  };
  if (dir === SOURCE) {
    return { ...tree, placements: [sourcePlacement(language, rootFiles)] };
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
