# @r_masseater/wism-rules

![Logo](https://raw.githubusercontent.com/masseater/wism/main/.github/logo.svg)

The official rules of [`@r_masseater/wism`](https://www.npmjs.com/package/@r_masseater/wism), the linter for the layout of the files git does not ignore and the dependencies between them in a [Vite+](https://viteplus.dev) repository. `structure()` returns settings for the `extends` of the `wism` key, with the `structure` plugin and an error for each of its rules:

- `placement`: a file sits where the kind of its directory allows.
- `layered-tree`: a module tree has no directory named after a layer of [Feature-Sliced Design](https://feature-sliced.design) or after a role such as `utils`.
- `outside-kinds`: a TypeScript, JavaScript or Rust file belongs to a kind.
- `public-api`: other modules are used through their entry file.
- `wildcard-export`: an entry file names what it exports.
- `module-cycle`: modules of one directory do not import each other in a cycle.

`colocation()` returns settings for the same `extends` with an error for each rule that keeps code beside the code that uses it:

- `crowded-module`: a directory holds at most 20 files directly.
- `entry-reexport-only`: the entry file of a module with other files declares nothing that it exports, except `src/lib.rs` and `src/main.rs`.
- `no-ancestor-entry-import`: no TypeScript file other than a test imports the entry file of a directory around it.
- `module-lca`: a module sits in the directory that holds all its users.
- `symbol-lca`: a declaration that only code in a deeper directory uses sits in that directory.
- `cohesive-exports`: the exports of a file share code or a file that uses them.
- `colocated-test`: a test or a fixture sits beside what it tests.

No rule is enabled until the settings are in `extends`.

## Core Concepts

- **Kind**: a type of directory, found by its marker file, such as a module tree or a skill.
- **Module**: a directory under `src/` that other code uses only through its entry file. For `module-cycle`, a file that sits directly next to such directories counts as a module too.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/wism @r_masseater/wism-rules
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { wism } from "@r_masseater/wism";
import { colocation, moduleTree, skill, structure } from "@r_masseater/wism-rules";

export default defineConfig({
  wism: {
    extends: [
      structure({
        kinds: [
          moduleTree({ paths: ["apps/*", "libs/*"] }),
          moduleTree({ paths: ["crates/*"], language: "rust" }),
          skill(),
        ],
      }),
      colocation(),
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

A kind applies to every directory that holds its marker file and matches its `paths`. `kinds` also takes a kind that you write yourself, for directories of another shape. Every rule starts as an error, and the `rules` next to `extends` turn one off. `colocation()` takes no options and uses the kinds of `structure()`. [lint-structure](skills/lint-structure/SKILL.md) lists the kinds with the layout each enforces, and how to fix the findings of each rule.

`isPublicEntry(path)` tells whether a file, given as a path from the directory of its workspace, is one that code outside may use: a file directly in `bin/` or `src/`, or the `index.*` of a module directly under `src/`. A tool that checks the `exports` of packages can ask it.

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/wism-rules": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [lint-structure](skills/lint-structure/SKILL.md)
