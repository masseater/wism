/** @hime5 wism-rules.test.colocation.expected */
export interface Expected {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

/** @hime5 wism-rules.test.colocation.case */
export interface Case {
  readonly name: string;
  readonly tree: Readonly<Record<string, string>>;
  readonly expected: readonly Expected[];
}

/** @hime5 wism-rules.test.colocation.package */
const PACKAGE = `{ "name": "kit", "imports": { "#/*": "./src/*" } }\n`;

/** @hime5 wism-rules.test.colocation.crate */
const CRATE = `[package]\nname = "scan"\n`;

/** @hime5 wism-rules.test.colocation.command */
const COMMAND = `import { run } from "../src/run/index.ts";\nrun();\n`;

/** @hime5 wism-rules.test.colocation.run-entry */
const RUN_ENTRY = `export { run } from "./run.ts";\n`;

/** @hime5 wism-rules.test.colocation.declaring */
const DECLARING =
  "Move the declarations into a file of the module and only export them again here.";

/** @hime5 wism-rules.test.colocation.cases */
export const CASES: readonly Case[] = [
  {
    name: "takes index.ts, index.server.ts and index.client.tsx for entry files of one module",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/src/index.ts": `export { ask } from "./ask/index.ts";\nexport { run } from "./run/index.ts";\n`,
      "libs/kit/src/ask/index.ts": `export { ask } from "./ask.ts";\n`,
      "libs/kit/src/ask/ask.ts": `import { save } from "#/store/index.server.ts";\nexport const ask = () => save();\n`,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import { lex } from "#/parse/index.ts";\nimport { parse } from "#/parse/index.server.ts";\nimport { show } from "#/store/index.client.tsx";\nimport { load } from "#/store/index.ts";\nexport const run = () => [lex(), load(), parse(), show()];\n`,
      "libs/kit/src/parse/index.ts": `export { lex } from "./lex.ts";\n`,
      "libs/kit/src/parse/index.server.ts": `export { parse } from "./parse.ts";\n`,
      "libs/kit/src/parse/lex.ts": "export const lex = () => 1;\n",
      "libs/kit/src/parse/parse.ts": "export const parse = () => 1;\n",
      "libs/kit/src/store/index.ts": `export { load } from "./load.ts";\n`,
      "libs/kit/src/store/index.server.ts": `export { save } from "./save.ts";\n`,
      "libs/kit/src/store/index.client.tsx": `export { show } from "./show.ts";\n`,
      "libs/kit/src/store/load.ts": "export const load = () => 1;\n",
      "libs/kit/src/store/save.ts": "export const save = () => 1;\n",
      "libs/kit/src/store/show.ts": "export const show = () => 1;\n",
    },
    expected: [
      {
        rule: "structure/module-lca",
        file: "libs/kit/src/parse/index.ts",
        line: 1,
        message:
          "is the entry file of libs/kit/src/parse, used only inside libs/kit/src/run. Move the directory into libs/kit/src/run.",
      },
    ],
  },
  {
    name: "counts what a crate opens to other crates as used from outside",
    tree: {
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "pub mod wide;\npub mod open;\npub(crate) mod half;\npub mod prelude { pub use crate::names::Name; }\nmod names;\nmod run;\npub use run::go;\npub(crate) use names::Inner;\n",
      "crates/core/src/wide.rs": "pub fn open() {}\npub(crate) fn close() {}\n",
      "crates/core/src/half.rs": "pub fn cut() {}\n",
      "crates/core/src/names.rs": "pub struct Name;\npub struct Inner;\n",
      "crates/core/src/open/mod.rs": "pub mod deep;\nmod read;\npub use read::read;\n",
      "crates/core/src/open/read.rs": "pub fn read() {}\n",
      "crates/core/src/open/deep.rs": "pub fn write() {}\n",
      "crates/core/src/run/mod.rs": "mod go;\npub use go::go;\n",
      "crates/core/src/run/go.rs":
        "use crate::half::cut;\nuse crate::names::{Inner, Name};\nuse crate::open::read;\nuse crate::wide::{close, open};\npub fn go(_: Inner, _: Name) { cut(); read(); close(); open(); }\n",
    },
    expected: [
      {
        rule: "structure/symbol-lca",
        file: "crates/core/src/half.rs",
        line: 1,
        message: "declares cut, used only inside crates/core/src/run. Move that code there.",
      },
      {
        rule: "structure/symbol-lca",
        file: "crates/core/src/names.rs",
        line: 1,
        message: "declares Inner, used only inside crates/core/src/run. Move that code there.",
      },
      {
        rule: "structure/symbol-lca",
        file: "crates/core/src/wide.rs",
        line: 1,
        message: "declares close, used only inside crates/core/src/run. Move that code there.",
      },
    ],
  },
  {
    name: "counts a Rust file that exports a name again and uses it itself",
    tree: {
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod error;\nmod syntax;\nmod read;\nmod run;\npub(crate) use error::Failure;\npub use read::read;\npub use run::go;\npub fn open() { let _ = Failure; }\n",
      "crates/core/src/error.rs": "pub(crate) struct Failure;\n",
      "crates/core/src/syntax.rs": "pub struct Node;\n",
      "crates/core/src/read.rs":
        "pub(crate) use crate::syntax::Node;\npub fn read() { let _ = Node; }\n",
      "crates/core/src/run/mod.rs": "mod go;\npub use go::go;\n",
      "crates/core/src/run/go.rs":
        "use crate::Failure;\nuse crate::read::Node;\npub fn go(_: Failure, _: Node) {}\n",
    },
    expected: [],
  },
  {
    name: "counts a glob of an enum as a use of the enum alone",
    tree: {
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod ask;\nmod kind;\nmod read;\nmod run;\npub use ask::ask;\npub use read::read;\npub use run::go;\n",
      "crates/core/src/kind.rs":
        "pub enum Kind { A, B }\npub const LIMIT: u8 = 1;\npub fn sample() -> u8 { 1 }\npub mod names { pub const MOST: u8 = 2; }\n",
      "crates/core/src/read.rs":
        "use crate::kind::Kind;\npub fn read() -> Kind { crate::kind::names::MOST; Kind::A }\n#[cfg(test)]\nmod tests { use crate::kind::sample; #[test] fn reads() { sample(); } }\n",
      "crates/core/src/ask/mod.rs": "mod ask;\npub use ask::ask;\n",
      "crates/core/src/ask/ask.rs": "pub fn ask() -> u8 { crate::kind::LIMIT }\n",
      "crates/core/src/run/mod.rs": "mod go;\npub use go::go;\n",
      "crates/core/src/run/go.rs":
        "use crate::kind::Kind::*;\nuse crate::kind::names::*;\npub fn go() { A; B; MOST; }\n",
    },
    expected: [
      {
        rule: "structure/symbol-lca",
        file: "crates/core/src/kind.rs",
        line: 1,
        message: "declares LIMIT, used only inside crates/core/src/ask. Move that code there.",
      },
    ],
  },
  {
    name: "takes a Rust file beside a directory of tests for a file like any other",
    tree: {
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod ask;\nmod emit;\nmod limits;\nmod text;\npub use ask::ask;\npub use emit::write;\n",
      "crates/core/src/ask.rs": "pub fn ask() -> u8 { crate::limits::MOST }\n",
      "crates/core/src/emit.rs":
        "pub fn write() -> u8 { crate::text::trim(); crate::limits::LEAST }\n\n#[cfg(test)]\nmod tests;\n",
      "crates/core/src/emit/tests.rs": "use super::write;\n#[test]\nfn writes() { write(); }\n",
      "crates/core/src/limits.rs":
        "pub const MOST: u8 = 2;\npub const LEAST: u8 = 1;\n\n#[cfg(test)]\nmod tests;\n",
      "crates/core/src/limits/tests.rs": "use super::MOST;\n#[test]\nfn holds() { MOST; }\n",
      "crates/core/src/text.rs": "pub fn trim() {}\n",
    },
    expected: [
      {
        rule: "structure/cohesive-exports",
        file: "crates/core/src/limits.rs",
        line: 1,
        message:
          "declares groups that share neither code nor a file that uses them: LEAST; MOST. Give each group a file of its own.",
      },
    ],
  },
  {
    name: "takes a Rust file of tests that names no code of the crate for a test",
    tree: {
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod emit;\nmod limits;\npub use emit::write;\npub use limits::MOST;\n",
      "crates/core/src/emit.rs": "pub fn write() -> u8 { 1 }\n\n#[cfg(test)]\nmod tests;\n",
      "crates/core/src/emit/tests.rs": "mod ends;\nmod starts;\n",
      "crates/core/src/emit/tests/ends.rs":
        "use crate::emit::write;\n#[test]\nfn ends() { write(); }\n",
      "crates/core/src/emit/tests/starts.rs":
        "use crate::emit::write;\n#[test]\nfn starts() { write(); }\n",
      "crates/core/src/limits.rs": "pub const MOST: u8 = 2;\n\n#[cfg(test)]\nmod tests;\n",
      "crates/core/src/limits/tests.rs": "#[test]\nfn counts() { assert_eq!(1 + 1, 2); }\n",
    },
    expected: [],
  },
  {
    name: "takes a Rust file of nothing but macros for production code",
    tree: {
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod ask;\nmod parse;\nmod write;\npub use ask::ask;\npub use write::write;\n",
      "crates/core/src/ask.rs": "pub fn ask() -> u8 { crate::parse::parse() }\n",
      "crates/core/src/write.rs": "pub fn write() -> u8 { crate::parse::parse() }\n",
      "crates/core/src/parse.rs": "#[macro_use]\nmod macros;\npub fn parse() -> u8 { twice!(1) }\n",
      "crates/core/src/parse/macros.rs": "macro_rules! twice { ($x:expr) => { $x * 2 } }\n",
    },
    expected: [
      {
        rule: "structure/entry-reexport-only",
        file: "crates/core/src/parse.rs",
        line: 1,
        message: `is the entry file of a module with other files, and declares parse itself. ${DECLARING}`,
      },
    ],
  },
  {
    name: "counts what package.json exports as used from outside",
    tree: {
      "libs/kit/package.json": `{ "name": "kit", "bin": "./src/start.ts", "exports": { "./parse": "./src/parse/index.ts", "./text": "./src/text.ts" }, "imports": { "#/*": "./src/*" } }\n`,
      "libs/kit/src/start.ts": `import { run } from "./run/index.ts";\nrun();\n`,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import { lex } from "#/lex/index.ts";\nimport { parse } from "#/parse/index.ts";\nimport { trim } from "#/text.ts";\nexport const run = () => parse(lex(trim()));\n`,
      "libs/kit/src/parse/index.ts": "export const parse = () => 1;\n",
      "libs/kit/src/lex/index.ts": "export const lex = () => 1;\n",
      "libs/kit/src/text.ts": "export const trim = () => 1;\n",
    },
    expected: [
      {
        rule: "structure/module-lca",
        file: "libs/kit/src/lex/index.ts",
        line: 1,
        message:
          "is the entry file of libs/kit/src/lex, used only inside libs/kit/src/run. Move the directory into libs/kit/src/run.",
      },
    ],
  },
  {
    name: "accepts code that sits where it is used",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": `import { run } from "../src/run/index.ts";\nimport { ask } from "../src/ask/index.ts";\nrun(ask());\n`,
      "libs/kit/src/text.ts": "export const trim = (text) => text;\n",
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import { trim } from "#/text.ts";\nimport { step } from "./step/index.ts";\nexport const run = () => trim(step());\n`,
      "libs/kit/src/run/run.test.ts": `import { ANSWER } from "./run.test.fixture.ts";\nimport { run } from "./run.ts";\nrun(ANSWER);\n`,
      "libs/kit/src/run/run.boundary.test.ts": `import { step } from "./step/index.ts";\nstep();\n`,
      "libs/kit/src/run/run.test.fixture.ts": "export const ANSWER = 1;\n",
      "libs/kit/src/run/step/index.ts": "export const step = () => 1;\n",
      "libs/kit/src/ask/index.ts": `import { trim } from "#/text.ts";\nexport const ask = () => trim("");\n`,
      "libs/kit/src/ask/skill.boundary.test.ts": `import { run } from "#/run/index.ts";\nrun();\n`,
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod parse;\nmod text;\nmod emit;\npub use parse::Token;\npub struct Own;\npub fn run() { emit::write(); text::trim(); }\n",
      "crates/core/src/text.rs": "pub fn trim() {}\n",
      "crates/core/src/emit.rs":
        "use crate::Own;\npub fn write(_: Own) { crate::text::trim(); }\n\n#[cfg(test)]\nmod tests;\n",
      "crates/core/src/emit/tests/mod.rs":
        "mod edges;\nuse super::*;\n#[test]\nfn writes() { write(Own); }\n",
      "crates/core/src/emit/tests/edges.rs":
        "use crate::emit::write;\n#[test]\nfn writes() { write(crate::Own); }\n",
      "crates/core/src/parse/mod.rs": "mod token;\npub use token::Token;\n",
      "crates/core/src/parse/token.rs": "pub struct Token;\n",
    },
    expected: [],
  },
  {
    name: "reports an entry file that declares beside other files",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/src/run/index.ts": `import { step } from "./step.ts";\nexport type Run = () => void;\nexport const run = () => step();\n`,
      "libs/kit/src/run/step.ts": "export const step = () => 1;\n",
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod parse;\nmod emit;\npub use parse::Token;\npub use emit::write;\n",
      "crates/core/src/parse/mod.rs": "mod lex;\npub struct Token(lex::Lex);\n",
      "crates/core/src/parse/lex.rs": "pub struct Lex;\n",
      "crates/core/src/emit.rs": "mod text;\npub fn write() { text::trim(); }\n",
      "crates/core/src/emit/text.rs": "pub fn trim() {}\n",
    },
    expected: [
      {
        rule: "structure/entry-reexport-only",
        file: "crates/core/src/emit.rs",
        line: 1,
        message: `is the entry file of a module with other files, and declares write itself. ${DECLARING}`,
      },
      {
        rule: "structure/entry-reexport-only",
        file: "crates/core/src/parse/mod.rs",
        line: 1,
        message: `is the entry file of a module with other files, and declares Token itself. ${DECLARING}`,
      },
      {
        rule: "structure/entry-reexport-only",
        file: "libs/kit/src/run/index.ts",
        line: 1,
        message: `is the entry file of a module with other files, and declares Run, run itself. ${DECLARING}`,
      },
    ],
  },
  {
    name: "reports an import of an entry file around the importing file",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": `import { run } from "../src/index.ts";\nrun();\n`,
      "libs/kit/src/index.ts": `export { run } from "./run/index.ts";\n`,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import type { Options } from "./options.ts";\nexport const run = () => 1;\n`,
      "libs/kit/src/run/options.ts": `import { run } from "./index.ts";\nimport { run as whole } from "#/index.ts";\nexport type Options = [run, whole];\n`,
      "libs/kit/src/run/options.test.ts": `import { run } from "./index.ts";\nrun();\n`,
    },
    expected: [
      {
        rule: "structure/no-ancestor-entry-import",
        file: "libs/kit/src/run/options.ts",
        line: 1,
        message:
          "imports libs/kit/src/run/index.ts, the entry file of a directory around this file. Import what this file uses from the file that declares it or, when that file is inside another module, from the entry file of that module.",
      },
      {
        rule: "structure/no-ancestor-entry-import",
        file: "libs/kit/src/run/options.ts",
        line: 2,
        message:
          "imports libs/kit/src/index.ts, the entry file of a directory around this file. Import what this file uses from the file that declares it or, when that file is inside another module, from the entry file of that module.",
      },
    ],
  },
  {
    name: "reports a module that only one other module uses, and not the ones that move along",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import { parse } from "#/parse/index.ts";\nexport const run = () => parse();\n`,
      "libs/kit/src/parse/index.ts": `export { lex as parse } from "./lex/index.ts";\n`,
      "libs/kit/src/parse/lex/index.ts": "export const lex = () => 1;\n",
      "libs/kit/src/ask/index.ts": "export const ask = () => 1;\n",
      "libs/kit/src/ask/ask.test.ts": `import { lex } from "#/parse/index.ts";\nimport { ask } from "./index.ts";\nask(lex);\n`,
    },
    expected: [
      {
        rule: "structure/module-lca",
        file: "libs/kit/src/parse/index.ts",
        line: 1,
        message:
          "is the entry file of libs/kit/src/parse, used only inside libs/kit/src/run. Move the directory into libs/kit/src/run.",
      },
    ],
  },
  {
    name: "reports code that only a deeper directory uses",
    tree: {
      "package.json": `{ "exports": { "./crates/*": "./crates/*" } }\n`,
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/src/polyfill.ts": "globalThis.ready = true;\n",
      "libs/kit/src/text.ts":
        "export const trim = () => 1;\nexport const split = () => 1;\nexport interface Options {}\nexport const open = (options: Options) => options;\n",
      "libs/kit/src/barrel.ts": `export * from "./text.ts";\n`,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import "#/polyfill.ts";\nimport * as text from "#/barrel.ts";\nimport type { Options } from "#/text.ts";\nexport const run = (options: Options) => text.trim(text.split(options));\n`,
      "libs/kit/alchemy.run.ts": `import { open } from "./src/text.ts";\nopen({});\n`,
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs": "mod parse;\nmod text;\npub use parse::Token;\n",
      "crates/core/src/text.rs":
        "pub fn trim() {}\n#[cfg(test)]\nmod tests { fn t() { super::trim(); } }\n",
      "crates/core/src/parse/mod.rs": "mod token;\npub use token::Token;\n",
      "crates/core/src/parse/token.rs": "use crate::text::trim;\npub struct Token;\n",
    },
    expected: [
      {
        rule: "structure/symbol-lca",
        file: "crates/core/src/text.rs",
        line: 1,
        message: "declares trim, used only inside crates/core/src/parse. Move that code there.",
      },
      {
        rule: "structure/symbol-lca",
        file: "libs/kit/src/polyfill.ts",
        line: 1,
        message: "is used only inside libs/kit/src/run. Move it there.",
      },
      {
        rule: "structure/symbol-lca",
        file: "libs/kit/src/text.ts",
        line: 1,
        message: "declares split, trim, used only inside libs/kit/src/run. Move that code there.",
      },
    ],
  },
  {
    name: "reports a file of exports that no code and no user holds together",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import { LIMIT, NAME } from "./constants.ts";\nimport { ask } from "./ask.ts";\nexport const run = () => ask(NAME, LIMIT);\n`,
      "libs/kit/src/run/ask.ts": `import { AGE } from "./constants.ts";\nexport const ask = () => AGE;\n`,
      "libs/kit/src/run/constants.ts":
        "const BASE = 1;\nexport const LIMIT = BASE;\nexport const NAME = 2;\nexport const AGE = 3;\nexport const UNUSED = 4;\n",
    },
    expected: [
      {
        rule: "structure/cohesive-exports",
        file: "libs/kit/src/run/constants.ts",
        line: 1,
        message:
          "declares groups that share neither code nor a file that uses them: AGE; LIMIT, NAME. Give each group a file of its own.",
      },
    ],
  },
  {
    name: "reports tests and fixtures away from what they test",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/bin/trim.ts": `import { trim } from "../src/text.ts";\ntrim();\n`,
      "libs/kit/src/text.ts": "export const trim = () => 1;\n",
      "libs/kit/src/run.test.ts": `import { trim } from "./text.ts";\nimport { run } from "./run/index.ts";\ntrim(run());\n`,
      "libs/kit/src/step.test.ts": `import { run } from "./run/index.ts";\nrun();\n`,
      "libs/kit/src/specs/step.test.tsx": `import { trim } from "../text.ts";\nimport { step } from "../run/index.ts";\nimport { VALUE } from "./values.test.fixture.ts";\nstep(trim(VALUE));\n`,
      "libs/kit/src/specs/values.test.fixture.ts": "export const VALUE = 1;\n",
      "libs/kit/src/specs/nothing.test.ts": "export {};\n",
      "libs/kit/src/values.test.fixture.ts": "export const VALUE = 1;\n",
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import { step } from "./step.ts";\nimport { trim } from "#/text.ts";\nexport const run = () => step(trim());\n`,
      "libs/kit/src/run/step.ts": `import { trim } from "#/text.ts";\nexport const step = () => trim();\n`,
      "libs/kit/src/run/run.test.ts": `import { VALUE } from "../values.test.fixture.ts";\nimport { run } from "./run.ts";\nrun(VALUE);\n`,
      "libs/kit/src/run/step.test.ts": `import { VALUE } from "../values.test.fixture.ts";\nimport { step } from "./step.ts";\nstep(VALUE);\n`,
    },
    expected: [
      {
        rule: "structure/colocated-test",
        file: "libs/kit/src/specs/step.test.tsx",
        line: 1,
        message:
          "tests code in libs/kit/src/run or around it, and none beside itself. Move it there.",
      },
      {
        rule: "structure/colocated-test",
        file: "libs/kit/src/step.test.ts",
        line: 1,
        message:
          "tests code in libs/kit/src/run or around it, and none beside itself. Move it there.",
      },
      {
        rule: "structure/colocated-test",
        file: "libs/kit/src/values.test.fixture.ts",
        line: 1,
        message: "is a fixture of the tests in libs/kit/src/run. Move it there.",
      },
    ],
  },
  {
    name: "reports tests and fixtures with the extension of any script",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": "export const run = () => 1;\n",
      "libs/kit/src/run/run.test.tsx": `import { VALUE } from "../values.test.fixture.tsx";\nimport { run } from "./run.ts";\nrun(VALUE);\n`,
      "libs/kit/src/values.test.fixture.tsx": "export const VALUE = 1;\n",
      "libs/kit/src/specs/call.test.js": `import { run } from "../run/index.ts";\nrun();\n`,
      "libs/kit/src/specs/load.test.mts": `import { run } from "../run/index.ts";\nrun();\n`,
    },
    expected: [
      {
        rule: "structure/colocated-test",
        file: "libs/kit/src/specs/call.test.js",
        line: 1,
        message:
          "tests code in libs/kit/src/run or around it, and none beside itself. Move it there.",
      },
      {
        rule: "structure/colocated-test",
        file: "libs/kit/src/specs/load.test.mts",
        line: 1,
        message:
          "tests code in libs/kit/src/run or around it, and none beside itself. Move it there.",
      },
      {
        rule: "structure/colocated-test",
        file: "libs/kit/src/values.test.fixture.tsx",
        line: 1,
        message: "is a fixture of the tests in libs/kit/src/run. Move it there.",
      },
    ],
  },
  {
    name: "counts what a test or a fixture shares with files outside src",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/bin/kit.test.ts": `import { VALUE } from "../src/values.test.fixture.ts";\nVALUE;\n`,
      "libs/kit/src/start.test.ts": `import { start } from "../bin/kit.ts";\nimport { run } from "./run/index.ts";\nstart(run);\n`,
      "libs/kit/src/values.test.fixture.ts": "export const VALUE = 1;\n",
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": "export const run = () => 1;\n",
      "libs/kit/src/run/run.test.ts": `import { VALUE } from "../values.test.fixture.ts";\nimport { run } from "./run.ts";\nrun(VALUE);\n`,
    },
    expected: [],
  },
  {
    name: "counts no test outside src as a user",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": COMMAND,
      "libs/kit/bin/kit.test.ts": `import { trim } from "../src/text.ts";\ntrim();\n`,
      "libs/kit/src/run/index.ts": RUN_ENTRY,
      "libs/kit/src/run/run.ts": `import { trim } from "#/text.ts";\nexport const run = () => trim();\n`,
      "libs/kit/src/text.ts": "export const trim = () => 1;\n",
    },
    expected: [
      {
        rule: "structure/symbol-lca",
        file: "libs/kit/src/text.ts",
        line: 1,
        message: "declares trim, used only inside libs/kit/src/run. Move that code there.",
      },
    ],
  },
  {
    name: "judges the only file of a module like a file beside it",
    tree: {
      "libs/kit/package.json": PACKAGE,
      "libs/kit/bin/kit.ts": `import { run } from "../src/run/index.ts";\nimport { ask } from "../src/ask/index.ts";\nrun(ask());\n`,
      "libs/kit/src/run/index.ts": `export { run } from "./run.ts";\nexport { stop } from "./stop.ts";\n`,
      "libs/kit/src/run/run.ts": `import { LIMIT, WAIT } from "#/limits/index.ts";\nimport { NAME } from "#/names/index.ts";\nexport const run = () => [LIMIT, WAIT, NAME];\n`,
      "libs/kit/src/run/stop.ts": `import { LAST } from "#/names/index.ts";\nexport const stop = () => LAST;\n`,
      "libs/kit/src/ask/index.ts": `import { LIMIT } from "#/limits/index.ts";\nimport { PROMPT } from "#/prompts/index.ts";\nexport const ask = () => [LIMIT, PROMPT];\n`,
      "libs/kit/src/start.ts": `import { HELLO } from "#/prompts/index.ts";\nexport const start = () => HELLO;\n`,
      "libs/kit/src/end.ts": `import { BYE } from "#/prompts/index.ts";\nexport const end = () => BYE;\n`,
      "libs/kit/src/limits/index.ts": "export const LIMIT = 1;\nexport const WAIT = 2;\n",
      "libs/kit/src/names/index.ts": "export const NAME = 1;\nexport const LAST = 2;\n",
      "libs/kit/src/prompts/index.ts":
        "export const PROMPT = 1;\nexport const HELLO = 2;\nexport const BYE = 3;\n",
      "crates/core/Cargo.toml": CRATE,
      "crates/core/src/lib.rs":
        "mod ask;\nmod limits;\nmod run;\npub use ask::ask;\npub use run::run;\n",
      "crates/core/src/ask.rs": "pub fn ask() -> u8 { crate::limits::MOST }\n",
      "crates/core/src/run.rs": "pub fn run() -> u8 { crate::limits::LEAST }\n",
      "crates/core/src/limits/mod.rs": "pub const MOST: u8 = 2;\npub const LEAST: u8 = 1;\n",
    },
    expected: [
      {
        rule: "structure/cohesive-exports",
        file: "crates/core/src/limits/mod.rs",
        line: 1,
        message:
          "declares groups that share neither code nor a file that uses them: LEAST; MOST. Give each group a file of its own.",
      },
      {
        rule: "structure/symbol-lca",
        file: "libs/kit/src/limits/index.ts",
        line: 1,
        message: "declares WAIT, used only inside libs/kit/src/run. Move that code there.",
      },
      {
        rule: "structure/cohesive-exports",
        file: "libs/kit/src/names/index.ts",
        line: 1,
        message:
          "declares groups that share neither code nor a file that uses them: LAST; NAME. Give each group a file of its own.",
      },
      {
        rule: "structure/module-lca",
        file: "libs/kit/src/names/index.ts",
        line: 1,
        message:
          "is the entry file of libs/kit/src/names, used only inside libs/kit/src/run. Move the directory into libs/kit/src/run.",
      },
      {
        rule: "structure/symbol-lca",
        file: "libs/kit/src/prompts/index.ts",
        line: 1,
        message: "declares PROMPT, used only inside libs/kit/src/ask. Move that code there.",
      },
      {
        rule: "structure/cohesive-exports",
        file: "libs/kit/src/prompts/index.ts",
        line: 1,
        message:
          "declares groups that share neither code nor a file that uses them: BYE; HELLO. Give each group a file of its own.",
      },
    ],
  },
];
