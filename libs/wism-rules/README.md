# @r_masseater/wism-rules

![Logo](https://raw.githubusercontent.com/masseater/wism/main/.github/logo.svg)

The official rules of [`@r_masseater/wism`](https://www.npmjs.com/package/@r_masseater/wism), the linter for the layout of tracked files and the dependencies between them in a [Vite+](https://viteplus.dev) repository. `structure()` returns settings for the `extends` of the `wism` key, with the `structure` plugin and an error for each of its rules:

- `placement`: a file sits where the kind of its directory allows.
- `layered-tree`: a module tree has no directory named after a layer of [Feature-Sliced Design](https://feature-sliced.design).
- `outside-kinds`: a TypeScript, JavaScript or Rust file belongs to a kind.
- `public-api`: other modules are used through their entry file.
- `wildcard-export`: an entry file names what it exports.
- `module-cycle`: modules of one directory do not import each other in a cycle.

No rule is enabled until the settings are in `extends`.

## Core Concepts

- **Kind**: a type of directory, found by its marker file, such as a module tree or a skill.
- **Module**: a directory under `src/` that other code uses only through its entry file.
- **Preset**: a group of rules, chosen from `entries`, `cycles` and `placement`.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/wism @r_masseater/wism-rules
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { wism } from "@r_masseater/wism";
import { moduleTree, skill, structure } from "@r_masseater/wism-rules";

export default defineConfig({
  wism: {
    extends: [
      structure({
        kinds: [
          moduleTree({ paths: ["apps/*", "libs/*"] }),
          moduleTree({ paths: ["crates/*"], language: "rust" }),
          skill(),
        ],
        presets: ["entries", "cycles", "placement"],
      }),
    ],
    rules: { "structure/wildcard-export": "off" },
  },
  run: { tasks: { wism: wism().task } },
});
```

```sh
vp install
vp run wism
```

A kind applies to every directory that holds its marker file and matches its `paths`: `moduleTree()` for TypeScript workspaces (`package.json`), `moduleTree({ language: "rust" })` for crates (`Cargo.toml`) and `skill()` for Agent Skills (`SKILL.md`). The run fails when one of the `paths` matches no such directory. `kinds` also takes a kind that you write yourself, for directories of another shape. A module tree keeps each directory under `src/` as a module used only through its `index.*`, or through its `mod.rs` in Rust. `presets` picks which of the rules run: `entries` is `public-api` and `wildcard-export`, `cycles` is `module-cycle`, and `placement` is `placement`, `layered-tree` and `outside-kinds`.

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/wism-rules": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [lint-structure](skills/lint-structure/SKILL.md)
