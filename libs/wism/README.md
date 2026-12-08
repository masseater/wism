# @r_masseater/wism

<img src="logo.svg" alt="wism logo" width="256">

The engine of a structure and dependency linter for TypeScript, Rust and Markdown, configured from
`vite.config.ts`.

A Rust addon reads every import, `use` path and Markdown link of the files git tracks into one
graph. Rules are TypeScript plugins that check that graph, so a rule package runs on every OS
without its own native build. The official presets are the `@r_masseater/wism/presets` subpath.

```ts
import "@r_masseater/wism/vite";
import type { Rule } from "@r_masseater/wism";
import { moduleTree, skill, structure } from "@r_masseater/wism/presets";
import { defineConfig } from "vite-plus";

const noGenerated: Rule = {
  meta: { description: "nothing imports the generated folder" },
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (edge.specifier.includes("/generated/")) {
        report({ path: edge.from, line: edge.line, message: "imports generated code" });
      }
    }
  },
};

const layout = structure({
  kinds: [moduleTree({ paths: ["apps/*", "libs/*"] }), moduleTree({ language: "rust" }), skill()],
});

export default defineConfig({
  wism: {
    ...layout,
    plugins: {
      ...layout.plugins,
      local: { rules: { "no-generated": noGenerated } },
    },
    rules: { ...layout.rules, "local/no-generated": "error" },
    ignores: ["**/fixtures/**"],
  },
});
```

Run `wism` to check the files git tracks, or call `lint` from code.

## Kinds

| Kind                               | Layout                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `moduleTree`                       | No layers. Each folder under `src/` is a module used only through its `index.*`, and modules never import each other in a cycle. |
| `moduleTree({ language: "rust" })` | The same tree for a Cargo crate, where a module is used only through its `mod.rs` or `<module>.rs`.                              |
| `skill`                            | The Agent Skill layout.                                                                                                          |

## Presets

| Preset      | Rules                           |
| ----------- | ------------------------------- |
| `entries`   | `public-api`, `wildcard-export` |
| `cycles`    | `module-cycle`                  |
| `placement` | `placement`, `layered-tree`     |
| `links`     | `link-target`                   |

`presets` defaults to all of them. Every rule of a chosen preset is an error, named
`structure/<rule>`. Override one with `rules`, such as `"structure/link-target": "warn"`.
`layered-tree` reports a folder at the top of a module tree named after a layer of
Feature-Sliced Design (`app`, `processes`, `pages`, `widgets`, `features`, `entities`, `shared`),
because a module tree has no layers.

The preset rules run in TypeScript on the import graph that the engine has read, so they need no native build of their own.

## Agent skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/wism": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.
