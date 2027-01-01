---
name: write-rules
description: Use when a repository that lints with @r_masseater/wism needs a structure or dependency check of its own, such as forbidding imports from one folder into another or requiring files to sit in certain places, written as a TypeScript rule over wism's graph of resolved imports and Rust use paths. Covers defineRule, definePlugin, what a rule receives, the shape of an edge, registering the rule in a plugin of the wism key of vite.config.ts as an error with options, combining it with the rules of @r_masseater/wism-rules through extends, writing it in Rust, and testing it by running the wism check on a temporary Git repository.
---

# write-rules

## 前提

- <skill:@r_masseater/wism-rules#lint-structure> when the repository also uses `structure()`: it owns the kinds and the rules of the `structure` plugin.
- [README](../../README.md)
- [rule types](../../src/rule.ts)

A wism rule is an object with `meta.description` and a `check`. wism calls `check` once per run with the whole graph, runs the Effect that it returns, if any, and turns each `report` into a finding named `plugin/rule`.

## Setup

```ts
import { defineConfig } from "@r_masseater/vpa";
import { definePlugin, defineRule, wism } from "@r_masseater/wism";

const noGenerated = defineRule({
  meta: { description: "Nothing imports the generated folder" },
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (edge.target.type === "file" && edge.target.value.includes("/generated/")) {
        report({
          file: edge.from,
          line: edge.line,
          column: edge.column,
          message: "imports generated code",
        });
      }
    }
  },
});

const local = definePlugin({ rules: { "no-generated": noGenerated } });

export default defineConfig({
  wism: {
    plugins: { local },
    rules: { "local/no-generated": "error" },
  },
  run: { tasks: { wism: wism().task } },
});
```

A rule runs only when `rules` names it as `<plugin key>/<rule key>` with `"error"` or `["error", options]`. Registering it in `plugins` alone runs nothing. A run with no enabled rule fails with `有効なルールが 0 個`.

## Core Patterns

### Read the graph

`check` receives:

| Field      | Value                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `root`     | Absolute path of the repository                                                                                                                                                            |
| `files`    | Every linted file, relative to `root`, with `/` separators, also when `wism` was given a few of them                                                                                       |
| `edges`    | One edge per resolved import, Rust path, entry of a `package.json` or public module of a `Cargo.toml`                                                                                      |
| `exports`  | The symbols that each file declares itself and exports: `{ "src/run.ts": { run: 0, stop: 1 } }`                                                                                            |
| `tests`    | The Rust files of a crate that only its test build reads: what `#[cfg(test)] mod …;` declares, what starts with `#![cfg(test)]`, and the modules below it, but not the targets in `tests/` |
| `options`  | The options of the rule's entry, decoded with the schema that the rule declares                                                                                                            |
| `settings` | The `settings` of the key, where the rules of a plugin share values                                                                                                                        |
| `report`   | Records a finding: `{ file, message, line?, column?, fix? }`, where `file` is relative to `root`                                                                                           |

An edge has `from` (the file that imports, or the `package.json` or `Cargo.toml`), `specifier` (what the source names, in Rust the whole path also for a name in a group: `crate::a::b` for `use crate::a::{b}`), `target`, `line`, `column`, `names` and `isTest`. `line` and `column` start at 1, and `column` counts UTF-16 units.

`names` lists what the edge takes from its target. `name` is the exported name, `default`, or `*` for all of them, and `as` is the name under which the file exports it again. When a Rust target has an `item`, `*` stands for what is inside that item, such as the variants of the enum in `use crate::kind::Kind::*`, and not for the other names of the file:

| Source                                                         | `names`                    |
| -------------------------------------------------------------- | -------------------------- |
| `import { a as b } from`, `use crate::m::a as b`               | `[{ name: "a" }]`          |
| `export { a as b } from`, `pub use crate::m::a as b`           | `[{ name: "a", as: "b" }]` |
| `export * from`, `pub use crate::m::*`                         | `[{ name: "*", as: "*" }]` |
| `export * as m from`, `import * as m from` with `export { m }` | `[{ name: "*", as: "m" }]` |
| `import * as m from` of which the file reads only `m.a`        | `[{ name: "a" }]`          |
| `import("…").A` as a type                                      | `[{ name: "A" }]`          |
| any other `import * as m`, `import()`, `require()`, `use …::*` | `[{ name: "*" }]`          |
| `exports` and `bin` of a `package.json`                        | `[{ name: "*" }]`          |
| a public module of a `Cargo.toml`                              | `[{ name: "a" }]`          |
| `import "./m.ts"`, a Rust path that ends at a module           | `[]`                       |

A file that exports a name again and also uses it itself lists both: `pub(crate) use crate::m::a` with a call of `a` below it has `[{ name: "a" }, { name: "a", as: "a" }]`, and so has `import { a } from` with `export { a }` and a call. With `pub use crate::m::*` each name that the file uses stands before the `*`.

`isTest` is true for a Rust path that only a test build reads, below `#[cfg(test)]` or in a `#[test]` function. It is false for TypeScript, where the name of a file says that it is a test.

The number of a symbol in `exports` names the group of its declaration. Two top-level declarations of a file are in one group when one refers to the other, also through declarations that the file does not export, so `{ run: 0, stop: 1 }` says that `run` and `stop` share nothing in the file. A symbol of another file that the file exports again is not in `exports`, and neither is a Rust item that only a test build has. In Rust every item that is not private counts as exported.

- In TypeScript and JavaScript, `import`, `export … from`, `import()`, `require()`, `import x = require()` and `import()` types are edges when they resolve to a file of the repository outside `node_modules`. The `target` is `{ type: "file", value: "<path from root>" }`, after relative paths, `tsconfig.json` path aliases and `package.json` `imports` such as `#/*` are resolved. An import of another workspace by its package name is an edge to the file that its `exports` names. Installed packages, `node:` modules and imports of missing files are not edges, and neither are `declare module`, `/// <reference>`, `require.resolve()`, `import.meta.resolve()`, `new URL()`, `vi.mock()` and JSDoc types.
- In a `package.json`, each local target of `exports`, in any condition, array or subpath, and each file of `bin` is an edge from the `package.json` to `{ type: "file", value: "<path from root>" }` when it names a linted file, with the written target as `specifier` and `[{ name: "*" }]` as `names`. A target with `*` below a subpath with `*` gives one edge for each file that Node.js reaches through it, without those that a nearer subpath such as `"./internal/*": null` takes. A file that is not linted, such as a build output, is not an edge, and `publishConfig`, `main`, `module`, `types` and `imports` are not read.
- In a `Cargo.toml` with a `[package]` whose library file is linted, each file module of that library that other crates can name is an edge to `{ type: "module", crate, from: [], module, item: [], file }`, at line 1 and column 1, with the path of the module, such as `crate::parse`, as `specifier`. These are the root, the modules that a plain `pub mod` opens in such a module, and the modules that it exports again as a whole with `pub use parse::lex` or `pub use parse::*`. `names` lists the plain `pub` items of the file, its inline modules included, and what a plain `pub use` exports again, with `*` for a glob. `pub(crate)` and `pub(super)` do not count. A module that shows no such name gives no edge.
- In Rust, each name of a `use` and each path in the code that leads into the own crate is an edge to `{ type: "module", crate: "src/lib.rs", from: ["run"], module: ["parse", "lex"], item: ["Token"], file: "src/parse/lex.rs" }`. `crate` is the file that the crate starts at, `from` the module of the file that writes the path, `module` the last module on the path that has a file of its own, `item` the names after it, and `file` the file of that module. `from` and `module` count from the root of the crate. An inline module is an item of its file, so `crate::parse::names::MAX` with `pub mod names { … }` in `src/parse.rs` has the `item` `["names", "MAX"]`, and `names` is its symbol in `exports`. `file` is missing for a module that is declared as `mod x;` and whose file is not there. A file that is several modules, or is in several crates of its package, has an edge for each of them, so the same place in the source can give several edges. A path that begins with a name from a `use` is an edge only when it goes on into another module, because the `use` already is one. A name that another file re-exports leads to that file, also when a private module there has the same name. Other crates are not edges, even those of the same workspace. Neither are the file that an `include!` names and the paths inside a macro named `quote`, `quote_spanned`, `parse_quote` or `parse_quote_spanned`, even one that the repository defines itself.

Match on `edge.target`, not on `edge.specifier`: an alias such as `@test/helpers.ts` names no folder of the file it reaches.

A file that wism cannot read whole has edges missing, so it is a finding of its own: `syntax`, `utf8` or `unreadable`. `rules` cannot turn these off; leave the file out with `ignores`. A `tsconfig.json` or `package.json` that an import needs to be resolved is reported also when `ignores` names it, so correct it.

### Take options from the rule entry

```ts
import { defineRule } from "@r_masseater/wism";
import { Schema } from "effect";

export const noTestSupport = defineRule({
  meta: { description: "Only tests import test support files" },
  options: Schema.Struct({ folders: Schema.Array(Schema.String) }),
  check: ({ edges, options: { folders }, report }) => {
    for (const edge of edges) {
      const reached = edge.target.type === "file" ? edge.target.value : "";
      const isTest = /\.test\.[cm]?[jt]sx?$/u.test(edge.from);
      const inside = (file: string): boolean =>
        folders.some((folder) => file.startsWith(`${folder}/`));
      if (!isTest && !inside(edge.from) && inside(reached)) {
        report({
          file: edge.from,
          line: edge.line,
          column: edge.column,
          message: `imports ${edge.specifier}, a test support file. Only tests may import it.`,
        });
      }
    }
  },
});
```

```ts
rules: { "local/no-test-support": ["error", { folders: ["libs/kit/src/testing"] }] },
```

The entry of the rule is checked against `options` before any rule runs: an unknown name, a missing one or a value of another type fails the check. A rule without `options` takes none. The edges include imports between files of the forbidden folder itself, so exempt those, as `inside(edge.from)` does.

### Correct a finding automatically

Give the report a `fix` when only one correction is right, such as replacing a specifier with the one path it may have. `vp run wism --fix` writes it.

```ts
report({
  file: edge.from,
  line: edge.line,
  column: edge.column,
  message: "imports through the old folder name",
  fix: { start, end, text: '"#/parse/index.ts"' },
});
```

`start` and `end` are the UTF-16 offsets of the text to replace, in the file without its byte order mark; read the file from `root` to find them. Leave `fix` out when the correction is a choice between several.

### Share values between the rules of a plugin

`options` belong to one rule. Values that several rules read, or that several entries of `extends` add to, go into `settings` under the name of the plugin. The layers are merged key by key, and a later layer replaces a list.

```ts
settings: { local: { folders: { testing: "libs/kit/src/testing" } } },
```

A rule reads them from `settings["local"]`, typed `unknown`.

### Combine with the structure rules

```ts
import { defineConfig } from "@r_masseater/vpa";
import { definePlugin, wism } from "@r_masseater/wism";
import { moduleTree, structure } from "@r_masseater/wism-rules";

import { noTestSupport } from "./libs/lint-rules/src/no-test-support/index.ts";

export default defineConfig({
  wism: {
    extends: [structure({ kinds: [moduleTree({ paths: ["libs/*"] })] })],
    plugins: { local: definePlugin({ rules: { "no-test-support": noTestSupport } }) },
    rules: { "local/no-test-support": ["error", { folders: ["libs/kit/src/testing"] }] },
  },
  run: { tasks: { wism: wism().task } },
});
```

The rule sits in a workspace of its own, here `libs/lint-rules`, because `structure` reports source files that belong to no kind, which a file next to `vite.config.ts` does not.

`structure` is the official plugin's key; do not use it for your own plugin.

### Write the rule in Rust

A Rust rule implements `Rule` of the `wism` crate, whose `Read` is `Graph` with `files`, `edges`, `exports`, `tests` and `settings`, and `plugin!` turns the rules into an addon that `nativePlugin(import.meta.url)` loads from the folder of its `Cargo.toml`. It appears in `plugins` and `rules` like a TypeScript rule.

`Options` is the type that the options of the rule are read into, and `context.options()` gives it. `context.root()` is the root of the repository. `context.files()` is always empty: take the paths from `files` of `Graph` and read a text yourself. Use `NoOptions` for a rule without options. Return `Err(Refused::new(message))` for a graph the rule cannot judge, and the check fails with that message and the name of the rule.

The crate is not on crates.io. Take it from Git at the tag of the installed `@r_masseater/wism`:

```toml
[package]
name = "local-rules"
version = "0.0.0"
edition = "2024"
publish = false

[lib]
crate-type = ["cdylib"]

[dependencies]
wism = { git = "https://github.com/masseater/wism", tag = "wism-v<version of @r_masseater/wism>" }
```

```rust
use wism::{Context, Graph, NoOptions, Refused, Rule, plugin};

pub struct NoWildcard;

impl Rule for NoWildcard {
    type Read = Graph;
    type Options = NoOptions;
    const NAME: &'static str = "no-wildcard";
    const DESCRIPTION: &'static str = "Leaves no wildcard re-export";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        for edge in &context.read().edges {
            let mut names = edge.names.iter();
            if names.any(|name| name.name == "*" && name.exported.is_some()) {
                context.report(edge.finding("re-exports with a wildcard"));
            }
        }
        Ok(())
    }
}

plugin!(NoWildcard);
```

A repository that checks itself with `@r_masseater/msch` also gives the crate `mimalloc` with `local_dynamic_tls` as its `#[global_allocator]`.

Next to the `Cargo.toml`, an `index.ts` exports the plugin. A repository that uses `structure` covers the crate with `moduleTree({ language: "rust", paths: [...] })`.

```ts
import { nativePlugin } from "@r_masseater/wism";

export const local = nativePlugin(import.meta.url);
```

### Test the rule

`lintFiles`, which every linter of the frame shares, writes the given files into a temporary Git repository, runs the key on it and gives the findings, as an Effect that needs Node.js services. The test needs `effect` and `@effect/platform-node`.

```ts
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { definePlugin, wism } from "@r_masseater/wism";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { noTestSupport } from "./index.ts";

test("reports an import of a test support file", async () => {
  const findings = await Effect.runPromise(
    lintFiles(wism(), {
      files: {
        "testing/seed.ts": "export const seed = 1;\n",
        "run.ts": 'import { seed } from "./testing/seed.ts";\n',
      },
      settings: {
        plugins: { local: definePlugin({ rules: { "no-test-support": noTestSupport } }) },
        rules: { "local/no-test-support": ["error", { folders: ["testing"] }] },
      },
    }).pipe(Effect.provide(nodeServices)),
  );
  expect(findings.map(({ rule, file, line }) => `${rule} ${file}:${line}`)).toStrictEqual([
    "local/no-test-support run.ts:1",
  ]);
});
```

## Common Mistakes

### HIGH: Registering the rule without enabling it

`plugins: { local: ... }` with no `"local/no-test-support"` entry in `rules` never calls `check`, and wism fails the run because no rule is enabled.

### HIGH: Matching on the written specifier

`edge.specifier.includes("/testing/")` misses `import { seed } from "@test/seed.ts"` resolved through a `tsconfig.json` path, and matches unrelated text. Compare `edge.target.value`, which is the path of the file reached ([script imports](../../native/script/src/reader.rs)).

### HIGH: `"warn"` in `rules`

A finding either fails the run or is not a rule. Write `"error"` or `"off"`.

### MEDIUM: Expecting edges for installed packages or missing files

A rule that forbids an installed package, or reports TypeScript imports of missing files, sees no edge for them. Read the file text yourself from `root` and `files` inside `check`, which may return an Effect such as `Effect.promise(() => readFile(join(root, file), "utf8"))`.

### MEDIUM: Failing inside `check`

An exception or a failed Effect in `check` stops the run with `local/<rule> が失敗した: <reason>`, and no rule gets any finding. Use `report` for what the repository has to fix. Return `Effect.fail("<reason>")` only when the rule cannot judge the graph at all, such as a setting that matches nothing ([run-rules.ts](../../src/run-rules.ts)).

### MEDIUM: Reporting absolute paths or no position

`report.file` is printed as given, so report `edge.from` or an entry of `files`, never `path.join(root, ...)`. Without `line` and `column` the finding points at `1:1` ([run-rules.ts](../../src/run-rules.ts)).

## Completion

- A fixture with one forbidden import makes the check return exactly one finding of `local/<rule>` at that import's line.
- The same fixture without the import returns no finding of the rule.
- `vp run wism` in the repository prints the finding with its file, position and rule id.
