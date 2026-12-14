---
name: write-rules
description: Use when a repository that lints with @r_masseater/wism needs a structure or dependency check of its own, such as forbidding imports from one folder into another, requiring files to sit in certain places, or checking Markdown links, written as a TypeScript rule over wism's graph of resolved imports, Rust use paths and Markdown links. Covers the Rule and RuleContext types, the GraphEdge shape, registering the rule in a plugin of the wism section of vite.config.ts with severity and options, combining it with the structure presets, and testing it with lint().
---

# write-rules

## 前提

- <skill:@r_masseater/wism#lint-structure> when the repository also uses `structure()`: it owns how to merge `plugins` and `rules` with the preset.
- [README](../../README.md)
- [config types](../../src/config/types.ts)
- [resolve.ts](../../src/rule/resolve.ts)
- [run.ts](../../src/run-rules/run.ts)
- [lint.ts](../../src/lint.ts)
- [lint.test.ts](../../src/lint.test.ts)
- [script imports](../../native/core/src/collect_imports/script.rs)
- [Markdown links](../../native/core/src/collect_imports/markdown.rs)
- [Rust use paths](../../native/core/src/collect_imports/rust.rs)

A wism rule is a plain object with `meta.description` and a synchronous `check`. wism calls `check` once per run with the whole graph and turns each `report` into a diagnostic named `plugin/rule`.

## Setup

```ts
import "@r_masseater/wism/vite";
import type { Plugin, Rule } from "@r_masseater/wism";
import { defineConfig } from "vite-plus";

const noGenerated: Rule = {
  meta: { description: "Nothing imports the generated folder" },
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (edge.target.type === "file" && edge.target.value.includes("/generated/")) {
        report({
          path: edge.from,
          line: edge.line,
          column: edge.column,
          message: "imports generated code",
        });
      }
    }
  },
};

const local: Plugin = { rules: { "no-generated": noGenerated } };

export default defineConfig({
  wism: {
    plugins: { local },
    rules: { "local/no-generated": "error" },
  },
});
```

A rule runs only when `rules` names it as `<plugin key>/<rule key>` with a severity other than `"off"`. Registering it in `plugins` alone runs nothing.

## Core Patterns

### Read the graph

`check` receives a `RuleContext`:

| Field     | Value                                                                                      |
| --------- | ------------------------------------------------------------------------------------------ |
| `root`    | Absolute path of the repository                                                            |
| `files`   | Every linted file, relative to `root`, with `/` separators                                 |
| `edges`   | One `GraphEdge` per resolved import, `use` path or local Markdown link                     |
| `options` | The options object of the rule's entry, `{}` when the entry is a plain severity            |
| `report`  | Records a finding: `{ path, message, line?, column? }`, where `path` is relative to `root` |

A `GraphEdge` has `from` (the file that imports), `specifier` (the text written in the source), `target`, `line`, `column` and `wildcard` (`export *`, `export * as`, or Rust `pub use ...::*`).

- A TypeScript or JavaScript import is an edge only when it resolves to a file of the repository outside `node_modules`. Its `target` is `{ type: "file", value: "<path from root>" }`, after relative paths, `tsconfig.json` path aliases and `package.json` `imports` such as `#/*` are resolved. Package imports, `node:` modules and relative imports of missing files are not edges.
- A Markdown link without a scheme, `#` or leading `/` is an edge to `{ type: "file" }` with the decoded path, even when no file exists there.
- A Rust path that starts with `crate`, `self` or `super` is an edge to `{ type: "module", value: ["parse", "lex", "Token"] }`, the path from the crate root with items included. External crates are not edges.

Match on `edge.target`, not on `edge.specifier`: an alias such as `@test/helpers.ts` names no folder of the file it reaches.

### Take options from the rule entry

```ts
import type { Rule } from "@r_masseater/wism";

const forbidden = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

export const noTestSupport: Rule = {
  meta: { description: "Only tests import test support files" },
  check: ({ edges, options, report }) => {
    const folders = forbidden(options["folders"]);
    for (const edge of edges) {
      const reached = edge.target.type === "file" ? edge.target.value : "";
      const isTest = /\.test\.[cm]?[jt]sx?$/u.test(edge.from);
      const inside = (file: string): boolean =>
        folders.some((folder) => file.startsWith(`${folder}/`));
      if (!isTest && !inside(edge.from) && inside(reached)) {
        report({
          path: edge.from,
          line: edge.line,
          column: edge.column,
          message: `imports ${edge.specifier}, a test support file. Only tests may import it.`,
        });
      }
    }
  },
};
```

```ts
import type { WismConfig } from "@r_masseater/wism";

import { noTestSupport } from "./wism-rules.ts";

const wism: WismConfig = {
  plugins: { local: { rules: { "no-test-support": noTestSupport } } },
  rules: { "local/no-test-support": ["error", { folders: ["libs/kit/src/testing"] }] },
};
```

`options` is typed `Readonly<Record<string, unknown>>`; check each value before using it. The edges include imports between files of the forbidden folder itself, so exempt those, as `inside(edge.from)` does.

### Combine with the structure preset

```ts
import "@r_masseater/wism/vite";
import { moduleTree, structure } from "@r_masseater/wism/presets";
import { defineConfig } from "vite-plus";

import { noTestSupport } from "./wism-rules.ts";

const layout = structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });

export default defineConfig({
  wism: {
    ...layout,
    plugins: { ...layout.plugins, local: { rules: { "no-test-support": noTestSupport } } },
    rules: {
      ...layout.rules,
      "local/no-test-support": ["error", { folders: ["libs/kit/src/testing"] }],
    },
  },
});
```

`structure` is the preset's plugin key; do not use it for your own plugin.

### Test the rule with `lint`

`lint` from `@r_masseater/wism` is an Effect that needs no services. Write the files under a temporary root, then pass the root, the file paths relative to it and the config:

```ts
import { lint } from "@r_masseater/wism";
import type { WismConfig } from "@r_masseater/wism";
import { Effect } from "effect";

const run = (root: string, files: readonly string[], config: WismConfig) =>
  Effect.runPromise(lint({ root, files, config }));
```

It resolves to diagnostics `{ path, line, column, rule, message, severity }` sorted by position, and fails with a `WismError` when a rule id names no configured rule.

## Common Mistakes

### HIGH: Registering the rule without enabling it

`plugins: { local: { rules: { "no-test-support": noTestSupport } } }` with no `"local/no-test-support"` entry in `rules` never calls `check`, and wism passes ([resolve.ts](../../src/rule/resolve.ts)).

### HIGH: Replacing the preset's plugins or rules

Setting `plugins: { local }` or `rules: { "local/x": "error" }` over `...layout` drops the `structure` plugin or its rules. A dropped plugin fails the run with `rules that no configured plugin defines`; dropped rules turn off silently. Spread `layout.plugins` and `layout.rules` ([lint.ts](../../src/lint.ts)).

### HIGH: Matching on the written specifier

`edge.specifier.includes("/testing/")` misses `import { seed } from "@test/seed.ts"` resolved through a `tsconfig.json` path, and matches unrelated text. Compare `edge.target.value`, which is the path of the file reached ([script imports](../../native/core/src/collect_imports/script.rs)).

### MEDIUM: Expecting edges for packages or missing files

A rule that forbids a package import, or reports TypeScript imports of missing files, sees no edge for them. Read the file text yourself from `root` and `files` with `node:fs` inside `check`; `check` must stay synchronous because wism does not await it ([run.ts](../../src/run-rules/run.ts)).

### MEDIUM: Reporting absolute paths or no position

`report.path` is printed as given, so report `edge.from` or an entry of `files`, never `path.join(root, ...)`. Without `line` and `column` the finding points at `1:1` ([run.ts](../../src/run-rules/run.ts)).

## Completion

- A fixture with one forbidden import makes `lint` return exactly one diagnostic of `local/<rule>` at that import's line, with the configured severity.
- The same fixture without the import returns no diagnostic of the rule, and `structure/*` findings are unchanged when the preset is in use.
- `wism` in the repository prints the finding as `path:line:column severity local/<rule> message`.
