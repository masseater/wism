# @r_masseater/wism

![Logo](https://raw.githubusercontent.com/masseater/wism/main/.github/logo.svg)

A linter for the layout of the files git tracks and the dependencies between them, run from the `wism` key of the `vite.config.ts` of a [Vite+](https://viteplus.dev) repository. A Rust addon reads every import and Rust path of the tracked files into one graph, and the rules you enable check that graph.

The package holds no rule, so a run fails until you enable one. The official rules are in [`@r_masseater/wism-rules`](https://www.npmjs.com/package/@r_masseater/wism-rules). A rule of your own is written in TypeScript with `defineRule` and `definePlugin`, or in Rust against the `wism` crate and loaded with `nativePlugin`.

## Core Concepts

- **Graph**: every tracked file with its imports and the paths of its Rust code into its own crate. An import leads to the file that TypeScript resolves it to, or to the file that runs when that is a declaration with the file beside it, such as `a.js` beside `a.d.ts`. A `package.json` leads to the files that its `exports` and `bin` name, and a `Cargo.toml` to the modules of its library that other crates can name, so the graph also says what leaves a workspace.
- **Rule**: a check over that graph. The package has none, so they come from `extends` or your own plugins.
- **Whole-repository run**: all files are checked at once, so there are no `overrides`. `wism <path>...` reads the same graph and prints only the findings in the given files.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/wism @r_masseater/wism-rules
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { definePlugin, defineRule, wism } from "@r_masseater/wism";
import { moduleTree, skill, structure } from "@r_masseater/wism-rules";

const noGenerated = defineRule({
  meta: { description: "Nothing imports the generated folder" },
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (edge.target.type === "file" && edge.target.value.includes("/generated/")) {
        report({ file: edge.from, line: edge.line, message: "imports generated code" });
      }
    }
  },
});

export default defineConfig({
  wism: {
    extends: [structure({ kinds: [moduleTree({ paths: ["apps/*", "libs/*"] }), skill()] })],
    plugins: { local: definePlugin({ rules: { "no-generated": noGenerated } }) },
    rules: { "local/no-generated": "error", "structure/wildcard-export": "off" },
    ignores: ["**/fixtures/**"],
  },
  run: { tasks: { wism: wism().task } },
});
```

```sh
vp install
vp run wism
```

A rule is `"error"`, `"off"` or `["error", options]`. The key takes `extends`, `plugins`, `rules`, `settings` and `ignores`. It takes no `overrides`, because the whole repository is checked at once.

A file that does not parse, is not UTF-8 or cannot be read is a finding (`syntax`, `utf8`, `unreadable`), because its imports would be missing from the graph. `ignores` leaves such a file out, except a `tsconfig.json` or `package.json` that an import needs to be resolved.

A report may carry `fix: { start, end, text }`, in offsets of the file without its byte order mark, and `vp run wism --fix` writes it. The official rules carry none, because where a file or an import belongs is a decision.

A rule written in Rust implements `Rule` of the `wism` crate, which reads the graph, and is loaded from the folder of its `Cargo.toml` with `nativePlugin(import.meta.url)`.

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/wism": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [write-rules](skills/write-rules/SKILL.md)
