/** @hime5 wism-rules.test.rules.found */
export interface Found {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/** @hime5 wism-rules.test.rules.at-start */
export const AT_START = { line: 1, column: 1 } as const;

/** @hime5 wism-rules.test.rules.says */
export const SAYS = {
  script: `sits outside src/. Put every module of a workspace under src/ as a module; only bin/, plugin.ts, *.config.ts, alchemy.*.ts and *.d.ts may stay at the workspace root.`,
  rust: `sits outside src/. Put every module of a crate under src/ as a module; only build.rs, benches/ and tests/ may stay outside.`,
  skill:
    "is not part of an Agent Skill's layout. A skill holds SKILL.md, usecases/, references/, scripts/, assets/ and evals/.",
  outside:
    "is covered by no placement of a kind and by no module tree of its language, so nothing checks where it sits or what it imports. Move it into a directory that a kind covers, or add a kind for its directory.",
  noLayers:
    "which is named after a layer or a role. Move each module in it up to a directory of its own, named after what it does.",
  ownEntry: "Import the module's entry file instead and export what other modules use from there.",
  share: "Move what they share into a module that both of them import.",
} as const;

/** @hime5 wism-rules.test.plugin.module-source */
export const MODULE_SOURCE = "export const value = 1;\n";

/** @hime5 wism-rules.test.plugin.lint-structure-tree */
export const LINT_STRUCTURE_TREE: Readonly<Record<string, string>> = {
  "libs/kit/package.json": `{ "name": "kit" }\n`,
  "libs/kit/kit.ts": MODULE_SOURCE,
  "libs/kit/src/index.ts": `import { lex } from "./parse/lex.ts";\nexport const run = lex;\n`,
  "libs/kit/src/parse/index.ts": `export * from "./lex.ts";\n`,
  "libs/kit/src/parse/lex.ts": "export const lex = 1;\n",
  "libs/kit/fixtures/broken/package.json": `{ "name": "broken" }\n`,
  "libs/kit/fixtures/broken/loose.ts": MODULE_SOURCE,
  "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
  "libs/core/src/lib.rs": "mod parse;\nuse crate::parse::lex::Token;\n",
  "libs/core/src/parse/mod.rs": "pub mod lex;\n",
  "libs/core/src/parse/lex.rs": "pub struct Token;\n",
  "libs/core/examples/demo.rs": "fn main() {}\n",
  "skills/write/SKILL.md": "# write\n",
  "skills/write/notes.txt": "notes\n",
};

/** @hime5 wism-rules.test.plugin.lint-structure-expected */
export const LINT_STRUCTURE_EXPECTED: readonly Found[] = [
  {
    ...AT_START,
    rule: "structure/placement",
    file: "libs/core/examples/demo.rs",
    message: SAYS.rust,
  },
  {
    rule: "structure/public-api",
    file: "libs/core/src/lib.rs",
    line: 2,
    column: 5,
    message: `reaches into crate::parse past its entry file (crate::parse::lex::Token). ${SAYS.ownEntry}`,
  },
  { ...AT_START, rule: "structure/placement", file: "libs/kit/kit.ts", message: SAYS.script },
  {
    ...AT_START,
    rule: "structure/entry-reexport-only",
    file: "libs/kit/src/index.ts",
    message:
      "is the entry file of a module with other files, and declares run itself. Move the declarations into a file of the module and only export them again here.",
  },
  {
    rule: "structure/public-api",
    file: "libs/kit/src/index.ts",
    line: 1,
    column: 21,
    message: `reaches into libs/kit/src/parse past its entry file (./parse/lex.ts). ${SAYS.ownEntry}`,
  },
  { ...AT_START, rule: "structure/placement", file: "skills/write/notes.txt", message: SAYS.skill },
];

/** @hime5 wism-rules.test.plugin.module-trees */
export const MODULE_TREES: Readonly<Record<string, string>> = {
  "libs/tree/package.json": `{ "name": "tree" }`,
  "libs/tree/bin/tree.ts": `import { run } from "../src/index.ts";\nrun();\n`,
  "libs/tree/src/index.ts": `import { parse } from "./parse/index.ts";\nimport { lex } from "./parse/lex/tokens.ts";\nexport const run = () => [parse, lex];\n`,
  "libs/tree/src/parse/index.ts": `export * from "./read.ts";\n`,
  "libs/tree/src/parse/read.ts": `import { lex } from "./lex/index.ts";\nexport const parse = lex;\n`,
  "libs/tree/src/parse/lex/index.ts": `export { lex } from "./tokens.ts";\n`,
  "libs/tree/src/parse/lex/tokens.ts": `export const lex = 1;\n`,
  "libs/tree/src/ask/index.ts": `import { tell } from "../tell/index.ts";\nexport const ask = () => tell;\n`,
  "libs/tree/src/tell/index.ts": `import { ask } from "../ask/index.ts";\nexport const tell = () => ask;\n`,
  "libs/tcore/Cargo.toml": `[package]\nname = "tcore"\n`,
  "libs/tcore/src/lib.rs": "mod parse;\nmod emit;\nuse crate::parse::lex::Token;\n",
  "libs/tcore/src/parse/mod.rs": "pub mod lex;\npub use self::lex::*;\nuse crate::emit::write;\n",
  "libs/tcore/src/parse/lex.rs": "pub struct Token;\n",
  "libs/tcore/src/emit.rs": "use crate::parse::Token;\npub fn write() {}\n",
};

/** @hime5 wism-rules.test.plugin.module-trees-expected */
export const MODULE_TREES_EXPECTED: readonly Found[] = [
  {
    rule: "structure/module-cycle",
    file: "libs/tcore/src/emit.rs",
    line: 1,
    column: 5,
    message: `is part of an import cycle between the modules emit, parse of libs/tcore/src. ${SAYS.share}`,
  },
  {
    rule: "structure/public-api",
    file: "libs/tcore/src/lib.rs",
    line: 3,
    column: 5,
    message: `reaches into crate::parse past its entry file (crate::parse::lex::Token). ${SAYS.ownEntry}`,
  },
  {
    rule: "structure/wildcard-export",
    file: "libs/tcore/src/parse/mod.rs",
    line: 2,
    column: 9,
    message: `re-exports everything from self::lex. Name what the module exports.`,
  },
  {
    rule: "structure/module-cycle",
    file: "libs/tcore/src/parse/mod.rs",
    line: 3,
    column: 5,
    message: `is part of an import cycle between the modules emit, parse of libs/tcore/src. ${SAYS.share}`,
  },
  {
    rule: "structure/module-cycle",
    file: "libs/tree/src/ask/index.ts",
    line: 1,
    column: 22,
    message: `is part of an import cycle between the modules ask, tell of libs/tree/src. ${SAYS.share}`,
  },
  {
    rule: "structure/public-api",
    file: "libs/tree/src/index.ts",
    line: 2,
    column: 21,
    message: `reaches into libs/tree/src/parse past its entry file (./parse/lex/tokens.ts). ${SAYS.ownEntry}`,
  },
  {
    rule: "structure/wildcard-export",
    file: "libs/tree/src/parse/index.ts",
    line: 1,
    column: 15,
    message: `re-exports everything from ./read.ts. Name what the entry file exports.`,
  },
  {
    rule: "structure/module-cycle",
    file: "libs/tree/src/tell/index.ts",
    line: 1,
    column: 21,
    message: `is part of an import cycle between the modules ask, tell of libs/tree/src. ${SAYS.share}`,
  },
];

/** @hime5 wism-rules.test.plugin.repeated-imports */
export const REPEATED_IMPORTS: Readonly<Record<string, string>> = {
  "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
  "libs/kit/package.json": `{ "name": "kit" }`,
  "libs/kit/src/index.ts": `import "./parse/lex.ts"; import "./parse/lex.ts";\nimport "./parse/lex.ts";\n`,
  "libs/kit/src/parse/lex.ts": MODULE_SOURCE,
};

/** @hime5 wism-rules.test.plugin.repeated-import */
const REPEATED_IMPORT = {
  rule: "structure/public-api",
  file: "libs/kit/src/index.ts",
  message: `reaches into libs/kit/src/parse past its entry file (./parse/lex.ts). ${SAYS.ownEntry}`,
} as const;

/** @hime5 wism-rules.test.plugin.repeated-imports-expected */
export const REPEATED_IMPORTS_EXPECTED: readonly Found[] = [
  { ...REPEATED_IMPORT, line: 1, column: 8 },
  { ...REPEATED_IMPORT, line: 1, column: 33 },
  { ...REPEATED_IMPORT, line: 2, column: 8 },
];
