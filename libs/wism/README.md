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
import { moduleTree, skill, structure, verticalSliceArchitecture } from "@r_masseater/wism/presets";
import { defineConfig } from "vite-plus";

const noSharedToApp: Rule = {
  meta: { description: "shared never links into app" },
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (edge.from.includes("/shared/") && edge.specifier.includes("/app/")) {
        report({ path: edge.from, line: edge.line, message: "points into app" });
      }
    }
  },
};

const layout = structure({
  kinds: [
    verticalSliceArchitecture({ paths: ["apps/*"] }),
    moduleTree({ paths: ["libs/*"] }),
    moduleTree({ language: "rust" }),
    skill(),
  ],
});

export default defineConfig({
  wism: {
    ...layout,
    plugins: {
      ...layout.plugins,
      local: { rules: { "no-shared-to-app": noSharedToApp } },
    },
    rules: { ...layout.rules, "local/no-shared-to-app": "error" },
    ignores: ["**/fixtures/**"],
  },
});
```

Run `wism` to check the files git tracks, or call `lint` from code.

## Kinds

| Kind                               | Layout                                                                                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verticalSliceArchitecture`        | `src/app`, `src/features` and `src/shared`. Each folder of `features` is a slice used only through its `index.*` or a `*.server.*` file, and `shared` holds segments. |
| `moduleTree`                       | No layers. Each folder under `src/` is a module used only through its `index.*`, and modules never import each other in a cycle.                                      |
| `moduleTree({ language: "rust" })` | The same tree for a Cargo crate, where a module is used only through its `mod.rs` or `<module>.rs`.                                                                   |
| `skill`                            | The Agent Skill layout.                                                                                                                                               |

## Presets

| Preset      | Rules                                                      |
| ----------- | ---------------------------------------------------------- |
| `layers`    | `layer-name`, `loose-file`, `layer-import`, `layered-tree` |
| `slices`    | `cross-slice`, `crowded-slice`                             |
| `entries`   | `public-api`, `wildcard-export`                            |
| `cycles`    | `module-cycle`                                             |
| `placement` | `placement`                                                |
| `links`     | `link-target`                                              |

`presets` defaults to all of them. Every rule of a chosen preset is an error, named
`structure/<rule>`. Override one with `rules`, such as `"structure/link-target": "warn"`.
`crowded-slice` reports `app` or a slice that holds more than 40 modules, not counting tests and
fixtures. `layered-tree` reports a folder at the top of a module tree named after a layer of
Feature-Sliced Design or vertical slices (`app`, `processes`, `pages`, `widgets`, `features`,
`entities`, `shared`), because a module tree has no layers.

The preset rules run in TypeScript on the import graph that the engine has read, so they need no native build of their own.

## Agent skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/wism": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.
