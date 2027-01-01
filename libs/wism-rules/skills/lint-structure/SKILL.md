---
name: lint-structure
description: Use when setting up or changing the structure and dependency lint of a repository with @r_masseater/wism-rules, or when its findings must be fixed. Covers choosing the directory kinds (TypeScript workspaces, Rust crates, Agent Skills) of `structure()` in the `wism` key of vite.config.ts, writing a kind for directories of another shape, turning a rule off, keeping files out of the lint, running `vp run wism`, and fixing structure/public-api, wildcard-export, module-cycle, placement, layered-tree and outside-kinds findings. Writing a project's own rule is a separate task.
---

# lint-structure

wism reads every import that resolves to a file of the repository and every Rust path into the own crate, of the files git lists, into one graph, and the rules check that graph. `structure()` from `@r_masseater/wism-rules` turns a list of directory kinds into settings for `extends`: one plugin named `structure` and its rules, each an error.

## Setup

Install `@r_masseater/wism` and `@r_masseater/wism-rules` with their peers, then put the key in the root `vite.config.ts`:

```ts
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
      }),
    ],
    rules: { "structure/wildcard-export": "off" },
    ignores: ["**/fixtures/**"],
  },
  run: { tasks: { wism: wism().task } },
});
```

Run `vp run wism` in the directory that holds `vite.config.ts`. It prints each finding with its rule, message and the line of the file in a frame, and exits 1 when there is any. A run with no enabled rule or no file fails instead of passing.

## Core Patterns

### Choose the kinds

A kind applies to every directory that holds its marker file and whose path matches one of its `paths` globs. The glob is matched against that directory as a path from the repository root, `.` for the root itself, with no trailing slash. A glob that starts with `!` takes directories away from what the others match, so a list needs at least one without it. Every other glob has to match at least one such directory, or the run fails with `paths "lib/*" of the kind module-tree matches no directory that holds package.json`. Without `paths`, every marker file in the repository starts a kind, including a `package.json` or `Cargo.toml` inside test fixtures.

Where a file may sit follows the nearest directory above it that a kind applies to. What it may import follows the nearest one above it with a module tree of its language, so the `scripts/` of a skill inside a workspace import the code of that workspace by the same rules as the workspace itself. A TypeScript, JavaScript or Rust file with neither above it is a finding, except a `*.config.{ts,mts,js,mjs}` at the root of the repository.

| Kind                               | Marker         | Layout it enforces                                                                                                                                                                                                            |
| ---------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `moduleTree()`                     | `package.json` | Scripts sit under `src/`; only `bin/**`, `*.config.{ts,mts,js,mjs}`, `alchemy.*.ts` and `*.d.{ts,mts,cts}` may sit outside. Each directory under `src/` is a module used through its `index.*`, with no cycles and no layers. |
| `moduleTree({ language: "rust" })` | `Cargo.toml`   | `.rs` files sit under `src/`; only `build.rs`, `benches/**` and `tests/**` may sit outside. A module is used through its `mod.rs` or `<module>.rs`.                                                                           |
| `skill()`                          | `SKILL.md`     | A skill directory holds only `SKILL.md`, `usecases/`, `references/`, `scripts/`, `assets/` and `evals/`.                                                                                                                      |

`index.*` is `index` with the extension of a script (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`) or of a declaration (`.d.ts`, `.d.mts`, `.d.cts`), so `index.test.ts` and `index.css` are no entry files.

`moduleTree({ rootFiles: ["plugin.ts"] })` lets the named files or globs sit next to `src/` too, and the message of `placement` names them.

`moduleTree({ dir: "lib" })` puts the module tree under `lib/` instead of `src/`, and `dir: ""` makes the directory itself the tree. Write the path without `./` and without a slash at either end. Any `dir` other than `src` also drops the placement of scripts for that kind, so files outside the tree are no longer reported and `rootFiles` has no effect.

Several `structure()` in `extends` add up: the kinds of all of them count, and a rule that one of them turns on checks every kind.

### Write a kind for directories of another shape

`kinds` also takes an object. `marker` is the name of a file, without a directory, and every directory that holds it is one of the kind. The patterns of `placements` are matched against the path below that directory, not below the repository root: a file that `files` matches and `allow` does not is a `placement` finding with `message`, or with a text made from `name`. Both lists take globs that start with `!`, next to at least one that does not. A field that no kind has fails the run.

```ts
const action = {
  name: "action",
  marker: "action.yml",
  paths: [".github/actions/*"],
  placements: [
    {
      files: ["**/*.ts"],
      allow: ["*.ts"],
      message: "sits in a directory of the action. Keep every script next to action.yml.",
    },
  ],
};

structure({ kinds: [action, moduleTree({ paths: ["libs/*"] })] });
```

A kind may also have `tree`, the module tree that `moduleTree()` fills in: `language` is `"typescript"` or `"rust"`, and `dir` is its directory below that of the kind, `""` for the same one.

### Turn a rule off or add rules next to `structure()`

`structure()` goes into `extends`, and the repository's own `rules` lie above it. A rule id is always `plugin/rule`; an entry is `"off"`, `"error"` or `["error", options]`. There is no `"warn"`. A rule of the project's own goes in `plugins` and `rules` next to `extends`; read <skill:@r_masseater/wism#write-rules> for writing it.

### Keep files out of the lint

`ignores` holds git glob patterns such as `**/fixtures/**`. Ignored files leave the graph entirely, so an ignored `package.json` hides its workspace from every kind. `vp run wism <pathspec>...` prints only the findings in the given paths, but the graph still holds every file that the key selects. The file list is `git ls-files -co --exclude-standard`, so untracked files that `.gitignore` does not exclude are linted too, and `ignores` is the only way to leave out a file that git tracks.

### Fix the findings

| Rule              | Finding                                                                                                                          | Fix                                                                                                                             |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `placement`       | A file sits where its kind allows nothing                                                                                        | Move it under `src/` as a module (or into the directories a skill allows); a `scripts/` directory of a workspace is not allowed |
| `layered-tree`    | A file sits in a top directory of a module tree named `app`, `processes`, `pages`, `widgets`, `features`, `entities` or `shared` | Move each module inside it up one level and name it after what it does                                                          |
| `public-api`      | An import reaches past another module's entry file                                                                               | Import the module's `index.*` (or `mod.rs`) and export what is needed from there                                                |
| `wildcard-export` | An entry file re-exports `*` (also `export * as name`, or `pub use ...::*` in Rust)                                              | Name each export                                                                                                                |
| `module-cycle`    | Sibling modules import each other in a cycle                                                                                     | Move what both use into a third module that both import                                                                         |
| `outside-kinds`   | A TypeScript, JavaScript or Rust file is covered by no placement and no module tree                                              | Move it into a directory that a kind covers, or add a kind for its directory                                                    |

Before fixing public-api, wildcard-export or module-cycle findings, or when deciding where a new module goes, read [module tree imports](references/module-trees.md).

## Common Mistakes

### HIGH: Writing `structure(...)` as the key instead of in `extends`

`wism: structure({ kinds })` puts a `plugins` and `rules` object where the key takes them, which works only while nothing else is written there. Put it in `extends: [structure({ kinds })]` so that `rules`, `plugins` and `ignores` written next to it fold over it.

### HIGH: Naming a rule without its plugin

`"placement": "off"` fails the whole run before any file is read, because no plugin has a rule of that id. Write `"structure/placement"` ([plugin.ts](../../src/structure/plugin.ts)).

### HIGH: `"warn"` in `rules`

`"structure/placement": "warn"` fails the decoding of the key. A rule is `"error"` or `"off"`.

### HIGH: A `paths` glob for something other than the marker's directory

`moduleTree({ paths: ["libs/kit/"] })` or `paths: ["libs"]` for workspaces at `libs/kit` matches nothing and fails the run. Write `libs/*` or `libs/kit`, and `.` for a workspace at the repository root ([layout.ts](../../src/layout/layout.ts)).

### HIGH: Turning `outside-kinds` off for code that no kind covers

The code then passes without a check of its place or its imports. Add a kind for its directory, and use `ignores` only for files that are not yours, such as a crate copied in to be patched.

## Completion

- `vp run wism` exits 0.
- A run that fails with an unknown rule id or an unmatched `paths` names what to correct.

## 出典

- [README](../../README.md)
- [plugin.ts](../../src/structure/plugin.ts)
- [official kinds](../../src/kind/official.ts)
- [layout.ts](../../src/layout/layout.ts)
- [placement.ts](../../src/check-placement/placement.ts)
- [crossings.ts](../../src/check-modules/crossings.ts)
- [entries.ts](../../src/check-modules/entries.ts)
- [cycles.ts](../../src/check-modules/cycles.ts)
- [plugin.boundary.test.ts](../../src/structure/plugin.boundary.test.ts)
