---
name: lint-structure
description: Use when setting up or changing the structure and dependency lint of a repository with @r_masseater/wism-rules, or when its findings must be fixed. Covers choosing the directory kinds (TypeScript workspaces, Rust crates, Agent Skills) of `structure()` in the `wism` key of vite.config.ts, writing a kind for directories of another shape, keeping code beside the code that uses it with `colocation()`, turning a rule off, keeping files out of the lint, running `vp run wism`, and fixing structure/public-api, wildcard-export, module-cycle, placement, layered-tree, outside-kinds, crowded-module, entry-reexport-only, no-ancestor-entry-import, module-lca, symbol-lca, cohesive-exports and colocated-test findings. Writing a project's own rule is a separate task.
---

# lint-structure

wism reads every import that resolves to a file of the repository and every Rust path into the own crate, of the files git lists, into one graph, and the rules check that graph. `structure()` from `@r_masseater/wism-rules` turns a list of directory kinds into settings for `extends`: one plugin named `structure` and its rules, each an error. `colocation()` turns on the rules of the same plugin that judge where code sits by who uses it.

## Setup

Install `@r_masseater/wism` and `@r_masseater/wism-rules` with their peers, then put the key in the root `vite.config.ts`:

```ts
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
    ignores: ["**/fixtures/**"],
  },
  run: { tasks: { wism: wism().task } },
});
```

Run `vp run wism` in the directory that holds `vite.config.ts`. It prints each finding with its rule, message and the line of the file in a frame, and exits 1 when there is any. A run with no enabled rule or no file fails instead of passing.

## Core Patterns

### Choose the kinds

A kind applies to every directory that holds its marker file and whose path matches one of its `paths` globs. The glob is matched against that directory as a path from the repository root, `.` for the root itself, with no trailing slash. Write what belongs to the kind: a glob that starts with `!` fails the run. Every glob has to match at least one such directory, or the run fails with `paths "lib/*" of the kind module-tree matches no directory that holds package.json`. Without `paths`, every marker file in the repository starts a kind, including a `package.json` or `Cargo.toml` inside test fixtures.

Where a file may sit follows the nearest directory above it that a kind applies to. What it may import follows the nearest one above it with a module tree of its language, so the `scripts/` of a skill inside a workspace import the code of that workspace by the same rules as the workspace itself. A TypeScript, JavaScript or Rust file with neither above it is a finding, except a `*.config.{ts,mts,js,mjs}` at the root of the repository.

| Kind                               | Marker         | Layout it enforces                                                                                                                                                                                                                         |
| ---------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `moduleTree()`                     | `package.json` | Scripts sit under `src/`; only `bin/**`, `plugin.ts`, `*.config.{ts,mts,js,mjs}`, `alchemy.*.ts` and `*.d.{ts,mts,cts}` may sit outside. Each directory under `src/` is a module used through its `index.*`, with no cycles and no layers. |
| `moduleTree({ language: "rust" })` | `Cargo.toml`   | `.rs` files sit under `src/`; only `build.rs`, `benches/**` and `tests/**` may sit outside. A module is used through its `mod.rs` or `<module>.rs`.                                                                                        |
| `skill()`                          | `SKILL.md`     | A skill directory holds only `SKILL.md`, `usecases/`, `references/`, `scripts/`, `assets/` and `evals/`.                                                                                                                                   |

`index.*` is `index` with the extension of a script (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`) or of a declaration (`.d.ts`, `.d.mts`, `.d.cts`), so `index.test.ts` and `index.css` are no entry files.

`moduleTree({ dir: "" })` takes the directory itself as the module tree, for a workspace without `src/`. Nothing of it lies outside the tree then, so `placement` has nothing to report. `dir` takes no other value than `"src"` and `""`.

Several `structure()` in `extends` add up: the kinds of all of them count, and a rule that one of them turns on checks every kind.

### Write a kind for directories of another shape

`kinds` also takes an object. `marker` is the name of a file, without a directory, and every directory that holds it is one of the kind. The patterns of `placements` are matched against the path below that directory, not below the repository root: a file that `files` matches and `allow` does not is a `placement` finding with `message`, or with a text made from `name`. A glob that starts with `!` and a field that no kind has fail the run, and so does an `allow` that lets through everything that `files` picks. To decide that, the linter makes paths from the globs of `files`, with each choice of a `{a,b}`, a few names for `*` and zero, one, two and four directories for `**`, and checks whether `allow` matches all of them. From a glob with a character class such as `[a-z]` or a range such as `{1..3}` it makes none; when no glob of `files` gives a path, only an `allow` that matches any path fails the run.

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

Only `moduleTree()` gives a module tree; a kind that you write says where files sit.

### Keep code beside the code that uses it

`colocation()` goes into `extends` next to `structure()`, takes no options and checks the module trees of the kinds that `structure()` names. Without a `moduleTree()` in `structure()` the run fails, because the rules would check nothing. `structure()` alone turns none of these rules on.

The rules follow each declaration through every re-export to the production files that use it, and compare the deepest directory that holds all of them with the place of the declaration. Read [colocation](references/colocation.md) for what counts as a use, and before moving code for `entry-reexport-only`, `module-lca`, `symbol-lca`, `cohesive-exports` or `colocated-test`.

### Turn a rule off or add rules next to `structure()`

`structure()` goes into `extends`, and the repository's own `rules` lie above it. A rule id is always `plugin/rule`; an entry is `"off"`, `"error"` or `["error", options]`. There is no `"warn"`. A rule of the project's own goes in `plugins` and `rules` next to `extends`; read <skill:@r_masseater/wism#write-rules> for writing it.

### Keep files out of the lint

`ignores` holds git glob patterns such as `**/fixtures/**`. Ignored files leave the graph entirely, so an ignored `package.json` hides its workspace from every kind. `vp run wism <pathspec>...` prints only the findings in the given paths, but the graph still holds every file that the key selects. The file list is `git ls-files -co --exclude-standard`, so untracked files that `.gitignore` does not exclude are linted too, and `ignores` is the only way to leave out a file that git tracks.

### Fix the findings

| Rule                       | Finding                                                                                                                                                                                                | Fix                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `placement`                | A file sits where its kind allows nothing                                                                                                                                                              | Move it under `src/` as a module (or into the directories a skill allows); a `scripts/` directory of a workspace is not allowed    |
| `layered-tree`             | A file sits in a top directory of a module tree named after a layer (`app`, `processes`, `pages`, `widgets`, `features`, `entities`, `shared`) or a role (`utils`, `types`, `helpers`, `lib`, `model`) | Move each module inside it up one level and name it after what it does                                                             |
| `public-api`               | An import reaches past another module's entry file                                                                                                                                                     | Import the module's `index.*` (or `mod.rs`) and export what is needed from there                                                   |
| `wildcard-export`          | An entry file re-exports `*` (also `export * as name`, or `pub use ...::*` in Rust)                                                                                                                    | Name each export                                                                                                                   |
| `module-cycle`             | Sibling modules import each other in a cycle                                                                                                                                                           | Move what both use into a third module that both import                                                                            |
| `outside-kinds`            | A TypeScript, JavaScript or Rust file is covered by no placement and no module tree                                                                                                                    | Move it into a directory that a kind covers, or add a kind for its directory                                                       |
| `crowded-module`           | More than 20 files sit directly in a directory, tests and fixtures not counted                                                                                                                         | Group the files that belong together into modules, each in a directory of its own                                                  |
| `entry-reexport-only`      | The entry file of a module with other files, other than `src/lib.rs` and `src/main.rs`, declares something itself                                                                                      | Move the declarations into a file of the module and export them again from the entry file                                          |
| `no-ancestor-entry-import` | A TypeScript file imports the `index.*` of its own directory or of one around it                                                                                                                       | Import what is used from the file that declares it or, when that file is inside another module, from the entry file of that module |
| `module-lca`               | Every file that uses a module sits inside one directory, which does not hold the module                                                                                                                | Move the directory of the module into the one that the message names                                                               |
| `symbol-lca`               | Every file that uses a declaration sits inside one directory below the file                                                                                                                            | Move the declaration, with the code it shares, into the directory that the message names                                           |
| `cohesive-exports`         | The exports of a file form groups that share neither code nor a file that uses them                                                                                                                    | Give each group a file named after what it does                                                                                    |
| `colocated-test`           | A test or a fixture (`*.test.fixture.*`) sits away from what it tests                                                                                                                                  | Move it into the directory that the message names                                                                                  |

Before fixing public-api, wildcard-export or module-cycle findings, or when deciding where a new module goes, read [module tree imports](references/module-trees.md).

## Common Mistakes

### HIGH: Writing `structure(...)` as the key instead of in `extends`

`wism: structure({ kinds })` puts a `plugins` and `rules` object where the key takes them, which works only while nothing else is written there. Put it in `extends: [structure({ kinds })]` so that `rules`, `plugins` and `ignores` written next to it fold over it.

### HIGH: Naming a rule without its plugin

`"placement": "off"` fails the whole run before any file is read, because no plugin has a rule of that id. Write `"structure/placement"` ([plugin.ts](../../src/plugin.ts)).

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
- [plugin.ts](../../src/plugin.ts)
- [official kinds](../../src/kind/official.ts)
- [layout.ts](../../src/layout/layout.ts)
- [placement.ts](../../src/check-placement/placement.ts)
- [crossings.ts](../../src/check-modules/crossings.ts)
- [entries.ts](../../src/check-modules/entries.ts)
- [cycles.ts](../../src/check-modules/cycles.ts)
- [gravity.ts](../../src/check-colocation/gravity.ts)
- [plugin.boundary.test.ts](../../src/plugin.boundary.test.ts)
