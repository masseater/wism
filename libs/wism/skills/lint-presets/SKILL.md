---
name: lint-presets
description: >
  Use when applying @r_masseater/wism/presets to a repository, choosing which presets (entries,
  cycles, placement, links) to turn on, declaring directory kinds with marker files, laying out
  TypeScript workspaces or Rust crates as a module tree, or fixing what its structure/ rules
  report.
---

# lint-presets

wism-presets is the official set of wism presets. Its rules belong to the plugin `structure`, are
named `structure/<rule>`, and run on the import graph the wism engine has already read.

## 前提

- <skill:@r_masseater/wism#lint-structure>

## Setup

```ts
import "@r_masseater/wism/vite";
import { moduleTree, skill, structure } from "@r_masseater/wism/presets";
import { defineConfig } from "vite-plus";

export default defineConfig({
  wism: structure({
    kinds: [moduleTree({ paths: ["apps/*", "libs/*"] }), moduleTree({ language: "rust" }), skill()],
  }),
});
```

`presets` picks the concerns and defaults to all of them: `entries` turns on `public-api` and
`wildcard-export`, `cycles` turns on `module-cycle`, `placement` turns on `placement` and
`layered-tree`, and `links` turns on `link-target`. Each chosen rule is an error. Override one with
`rules`, such as `"structure/link-target": "warn"`.

## Kinds

A kind has a `name`, a `marker` file and optional `paths` globs that the marker's directory must
match. A file belongs to the innermost directory that holds a marker.

- `placements` list which files (`files`) may sit where (`allow`). A file outside them is a
  `structure/placement` error.
- `tree` makes every folder under `dir` a module used only through its `entries`, with no cycles
  between the modules of one folder, and no folder at the top of `dir` named in `layerNames`.

`moduleTree` has no layers. `language: "rust"` makes it read a Cargo crate, whose module entries
are `mod.rs` or `<module>.rs`. `skill` covers the Agent Skill layout.

## Rules

`placement`, `layered-tree`, `public-api`, `wildcard-export`, `module-cycle` and `link-target`.

- Move each module of the layer up to its own folder under `src/`, named after what it does, when
  `layered-tree` fires. `moduleTree` names the layers of Feature-Sliced Design in `layerNames`.
- Import a module through its entry file, and export what others use from there, when
  `public-api` fires.
- Move what two modules share into a third module that both import when `module-cycle` fires.
- Track the linked file or fix the path when `link-target` fires.

This skill describes [`src/presets`](../../src/presets/index.ts), [`src/presets/preset.ts`](../../src/presets/preset.ts) and [`src/kind/presets.ts`](../../src/kind/presets.ts).
