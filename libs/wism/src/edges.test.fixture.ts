/** @hime5 wism.test.edges.case */
export interface Case {
  readonly name: string;
  readonly tree: Readonly<Record<string, string>>;
  readonly expected: readonly string[];
}

/** @hime5 wism.test.edges.empty */
const EMPTY = "export {};\n";

/** @hime5 wism.test.edges.crate */
const CRATE = `[package]\nname = "kit"\nversion = "0.1.0"\nedition = "2024"\n`;

/** @hime5 wism.test.edges.edges */
export const EDGES: readonly Case[] = [
  {
    name: "reads Rust paths that start with a module or an imported name",
    tree: {
      "kit/Cargo.toml": CRATE,
      "kit/src/lib.rs":
        "mod parse;\npub use parse::*;\nuse parse::lex::Token;\npub fn run() { parse::lex::run(); }\n",
      "kit/src/parse/mod.rs": "pub mod lex;\n",
      "kit/src/parse/lex.rs": "pub struct Token;\npub fn run() {}\n",
    },
    expected: [
      "kit/Cargo.toml:1:1  [run] [*]",
      "kit/Cargo.toml:1:1 parse::lex [Token] [run]",
      "kit/src/lib.rs:2:9 parse [* as *]",
      "kit/src/lib.rs:3:5 parse::lex::Token [Token]",
      "kit/src/lib.rs:4:16 parse::lex::run [run]",
    ],
  },
  {
    name: "follows raw module names and path attributes to their files",
    tree: {
      "kit/Cargo.toml": CRATE,
      "kit/src/lib.rs":
        '#[path = "odd/place.rs"]\nmod renamed;\nmod r#type;\nuse crate::r#type::T;\nuse crate::renamed::U;\n',
      "kit/src/type.rs": "pub struct T;\n",
      "kit/src/odd/place.rs": "pub struct U;\nuse super::r#type::T;\n",
    },
    expected: [
      "kit/src/lib.rs:4:5 type::T [T]",
      "kit/src/lib.rs:5:5 renamed::U [U]",
      "kit/src/odd/place.rs:2:5 type::T [T]",
    ],
  },
  {
    name: "reads every way TypeScript names another file",
    tree: {
      "src/a.ts": EMPTY,
      "src/b.ts": EMPTY,
      "src/c.ts": EMPTY,
      "src/g.ts": EMPTY,
      "src/h.ts": EMPTY,
      "src/index.ts":
        'export type A = import("./a.ts").A;\nimport b = require("./b.ts");\nconst c = require("./c.ts");\nconst g = import("./\\u0067.ts");\nconst h = import(`./h.ts`);\nexport { b, c, g, h };\n',
    },
    expected: [
      "src/index.ts:1:24 src/a.ts [A]",
      "src/index.ts:2:20 src/b.ts [*]",
      "src/index.ts:3:19 src/c.ts [*]",
      "src/index.ts:4:18 src/g.ts [*]",
      "src/index.ts:5:18 src/h.ts [*]",
    ],
  },
  {
    name: "resolves the output name of a source file and declaration files",
    tree: {
      "src/d.tsx": EMPTY,
      "src/e.d.ts": EMPTY,
      "src/f.d.ts": EMPTY,
      "src/i.d.mts": EMPTY,
      "src/j.js": EMPTY,
      "src/j.d.ts": EMPTY,
      "src/index.ts":
        'import "./d.jsx";\nimport "./e.js";\nimport "./f";\nimport "./i.mjs";\nimport "./j.js";\n',
    },
    expected: [
      "src/index.ts:1:8 src/d.tsx",
      "src/index.ts:2:8 src/e.d.ts",
      "src/index.ts:3:8 src/f.d.ts",
      "src/index.ts:4:8 src/i.d.mts",
      "src/index.ts:5:8 src/j.js",
    ],
  },
  {
    name: "counts columns in UTF-16 units and leaves the byte order mark out",
    tree: {
      "src/index.ts": '\uFEFFconst 日本 = "😀"; import "./j.ts";\n',
      "src/j.ts": EMPTY,
      "kit/Cargo.toml": CRATE,
      "kit/src/lib.rs": '\uFEFFmod a; const X: &str = "😀日"; use crate::a::B;\n',
      "kit/src/a.rs": "pub struct B;\n",
    },
    expected: ["kit/src/lib.rs:1:35 a::B [B]", "src/index.ts:1:25 src/j.ts"],
  },
  {
    name: "keeps file and module names that are not ASCII",
    tree: {
      "src/index.ts": 'import "./読み.ts";\n',
      "src/読み.ts": EMPTY,
      "kit/Cargo.toml": CRATE,
      "kit/src/lib.rs": "mod 読み;\nuse crate::読み::書き;\n",
      "kit/src/読み.rs": "pub struct 書き;\n",
    },
    expected: ["kit/src/lib.rs:2:5 読み::書き [書き]", "src/index.ts:1:8 src/読み.ts"],
  },
];

/** @hime5 wism.test.edges.unread */
export const UNREAD: readonly Case[] = [
  {
    name: "reports a source file that does not parse",
    tree: {
      "kit/Cargo.toml": CRATE,
      "kit/src/lib.rs": "mod a;\nuse crate::a::B;\nfn broken( {\n",
      "kit/src/a.rs": "pub struct B;\n",
      "src/a.ts": EMPTY,
      "src/index.ts": 'import "./a.ts";\nconst = ;\nimport "./b.ts";\n',
    },
    expected: ["syntax kit/src/lib.rs:3", "syntax src/index.ts:2"],
  },
  {
    name: "reports a tsconfig.json that does not parse",
    tree: {
      "src/a.ts": EMPTY,
      "src/index.ts": 'import "@/a.ts";\n',
      "tsconfig.json": '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] }\n',
    },
    expected: ["syntax tsconfig.json:2"],
  },
];
