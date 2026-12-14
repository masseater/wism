/** @hime5 wism.test.lint-structure.module-source */
const MODULE = "export const value = 1;\n";

/** @hime5 wism.test.lint-structure.lint-structure-tree */
export const LINT_STRUCTURE_TREE: Readonly<Record<string, string>> = {
  "libs/kit/package.json": `{ "name": "kit" }\n`,
  "libs/kit/kit.ts": MODULE,
  "libs/kit/src/index.ts": `import { lex } from "./parse/lex.ts";\nexport const run = lex;\n`,
  "libs/kit/src/parse/index.ts": `export { lex } from "./lex.ts";\n`,
  "libs/kit/src/parse/lex.ts": "export const lex = 1;\n",
  "libs/kit/README.md": "# kit\n\n[guide](./docs/guide.md)\n",
  "libs/kit/fixtures/broken/package.json": `{ "name": "broken" }\n`,
  "libs/kit/fixtures/broken/loose.ts": MODULE,
  "libs/kit/fixtures/broken/README.md": "[gone](./gone.md)\n",
  "libs/core/Cargo.toml": `[package]\nname = "core"\n`,
  "libs/core/src/lib.rs": "mod parse;\nuse crate::parse::lex::Token;\n",
  "libs/core/src/parse/mod.rs": "pub mod lex;\n",
  "libs/core/src/parse/lex.rs": "pub struct Token;\n",
  "libs/core/examples/demo.rs": "fn main() {}\n",
  "skills/write/SKILL.md": "# write\n",
  "skills/write/notes.txt": "notes\n",
};

/** @hime5 wism.test.lint-structure.lint-structure-expected */
export const LINT_STRUCTURE_EXPECTED: readonly string[] = [
  "error structure/placement libs/core/examples/demo.rs:1",
  "error structure/public-api libs/core/src/lib.rs:2",
  "warn structure/link-target libs/kit/README.md:3",
  "error structure/placement libs/kit/kit.ts:1",
  "error structure/public-api libs/kit/src/index.ts:1",
  "error structure/placement skills/write/notes.txt:1",
];
