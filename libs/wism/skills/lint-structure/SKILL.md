---
name: lint-structure
description: Use when setting up or changing the structure and dependency lint of a repository with @r_masseater/wism, or when its findings must be fixed. Covers choosing the directory kinds (TypeScript workspaces, Rust crates, Agent Skills) and presets of `structure()` in the `wism` section of vite.config.ts, changing a rule's severity, keeping files out of the lint, running the `wism` command, and fixing structure/public-api, wildcard-export, module-cycle, placement, layered-tree and link-target findings. Writing a project's own rule is a separate task.
---

# lint-structure

wism reads every import that resolves to a file of the repository, every Rust `use` path and every local Markdown link of the files git lists into one graph, and its rules check that graph. `structure()` from `@r_masseater/wism/presets` turns a list of directory kinds into a whole `wism` section: one plugin named `structure` and its rules, each an error.

## Setup

Install `@r_masseater/wism` with its peers `effect`, `@effect/platform-node-shared`, `vite` and `vite-plus`, then put the section in the root `vite.config.ts`:

```ts
import "@r_masseater/wism/vite";
import { moduleTree, skill, structure } from "@r_masseater/wism/presets";
import { defineConfig } from "vite-plus";

const layout = structure({
  kinds: [
    moduleTree({ paths: ["apps/*", "libs/*"] }),
    moduleTree({ paths: ["crates/*"], language: "rust" }),
    skill(),
  ],
});

export default defineConfig({
  wism: {
    ...layout,
    rules: { ...layout.rules, "structure/link-target": "warn" },
    ignores: ["**/fixtures/**"],
  },
});
```

The side-effect import `@r_masseater/wism/vite` adds the `wism` key to Vite's `UserConfig` type; without it `defineConfig` rejects the key.

Run `wism` in the directory that holds `vite.config.ts` (it reads `vite.config.ts`, `.mts`, `.js` or `.mjs` from the current directory). It prints one `path:line:column severity rule message` line per finding, exits 1 when any finding is an error and 0 when all are warnings.

## Core Patterns

### Choose the kinds

A kind applies to every directory that holds its marker file and whose path matches one of its `paths` globs. The glob is matched against that directory as a path from the repository root, `.` for the root itself, with no trailing slash. Without `paths`, every marker file in the repository starts a kind, including a `package.json` or `Cargo.toml` inside test fixtures. A file belongs to the nearest directory above it that a kind applies to.

| Kind                               | Marker         | Layout it enforces                                                                                                                                                                                                         |
| ---------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `moduleTree()`                     | `package.json` | Scripts sit under `src/`; only `bin/**`, `*.config.{ts,mts,js,mjs}`, `alchemy.*.ts` and `*.d.{ts,mts,cts}` may sit outside. Each folder under `src/` is a module used through its `index.*`, with no cycles and no layers. |
| `moduleTree({ language: "rust" })` | `Cargo.toml`   | `.rs` files sit under `src/`; only `build.rs`, `benches/**` and `tests/**` may sit outside. A module is used through its `mod.rs` or `<module>.rs`.                                                                        |
| `skill()`                          | `SKILL.md`     | A skill directory holds only `SKILL.md`, `usecases/`, `references/`, `scripts/` and `assets/`.                                                                                                                             |

`moduleTree({ dir: "lib" })` puts the module tree under `lib/` instead of `src/`. Any `dir` other than `src` also drops the placement of scripts for that kind, so files outside the tree are no longer reported.

### Choose the presets

`presets` defaults to all four. Pass a subset to turn on only their rules:

| Preset      | Rules                                               |
| ----------- | --------------------------------------------------- |
| `entries`   | `structure/public-api`, `structure/wildcard-export` |
| `cycles`    | `structure/module-cycle`                            |
| `placement` | `structure/placement`, `structure/layered-tree`     |
| `links`     | `structure/link-target`                             |

```ts
const layout = structure({
  kinds: [moduleTree({ paths: ["libs/*"] })],
  presets: ["placement", "links"],
});
```

### Change a severity or add rules without losing the preset

`structure()` returns `plugins`, `rules` and, when given, `ignores`. Spread the returned object, and spread `layout.rules` and `layout.plugins` again in any key that you set yourself. A rule id is always `plugin/rule`; an entry is `"off"`, `"warn"`, `"error"` or `[severity, options]`.

```ts
import "@r_masseater/wism/vite";
import type { Plugin } from "@r_masseater/wism";
import { moduleTree, structure } from "@r_masseater/wism/presets";
import { defineConfig } from "vite-plus";

const layout = structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });
const local: Plugin = { rules: {} };

export default defineConfig({
  wism: {
    ...layout,
    plugins: { ...layout.plugins, local },
    rules: {
      ...layout.rules,
      "structure/module-cycle": "warn",
      "structure/layered-tree": "off",
    },
  },
});
```

When the project's own rule is the task, read <skill:@r_masseater/wism#write-rules>.

### Keep files out of the lint

`ignores` holds git glob patterns such as `**/fixtures/**`. Ignored files leave the graph entirely, as do files that git marks `linguist-vendored`, `linguist-generated` or `linguist-documentation` in `.gitattributes`. `wism <pathspec>...` lints only the given paths. The file list is `git ls-files -co --exclude-standard`, so untracked files that `.gitignore` does not exclude are linted too.

### Fix the findings

| Rule              | Finding                                                                                                           | Fix                                                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `placement`       | A file sits where its kind allows nothing                                                                         | Move it under `src/` as a module (or into the skill's allowed folders); a `scripts/` folder of a workspace is not allowed |
| `layered-tree`    | A top folder of a module tree is named `app`, `processes`, `pages`, `widgets`, `features`, `entities` or `shared` | Move each module inside it up one level and name it after what it does                                                    |
| `public-api`      | An import reaches past another module's entry file                                                                | Import the module's `index.*` (or `mod.rs`) and export what is needed from there                                          |
| `wildcard-export` | An entry file re-exports `*` (also `export * as name`, or `pub use ...::*` in Rust)                               | Name each export                                                                                                          |
| `module-cycle`    | Sibling modules import each other in a cycle                                                                      | Move what both use into a third module that both import                                                                   |
| `link-target`     | A relative Markdown link points at no listed file                                                                 | Fix the link or add the file; a link to a folder passes when a listed file sits under it                                  |

Before fixing public-api, wildcard-export or module-cycle findings, or when deciding where a new module goes, read [module tree imports](references/module-trees.md).

## Common Mistakes

### HIGH: Setting `rules` or `plugins` without spreading the preset's

```ts
import type { WismConfig } from "@r_masseater/wism";
import { moduleTree, structure } from "@r_masseater/wism/presets";

const layout = structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });
const wism: WismConfig = { ...layout, rules: { "structure/link-target": "warn" } };
```

The written `rules` replaces `layout.rules`, so every other structure rule is off and wism passes silently. Writing `plugins` without `...layout.plugins` removes the `structure` plugin, and the run fails with `rules that no configured plugin defines: structure/...`. Spread both, as shown above ([resolve.ts](../../src/rule/resolve.ts), [preset.ts](../../src/presets/preset.ts)).

### HIGH: Naming a rule without its plugin

`"link-target": "warn"` or `"placement": "off"` fails the whole run with `rules that no configured plugin defines: link-target. Name each rule plugin/rule.` Write `"structure/link-target"` ([resolve.ts](../../src/rule/resolve.ts)).

### HIGH: A `paths` glob that matches no marker directory

`moduleTree({ paths: ["libs/kit/"] })` or `paths: ["libs"]` for workspaces at `libs/kit` matches nothing, so the kind never applies and every structure rule passes. Write `libs/*` or `libs/kit`, and `.` for a workspace at the repository root ([layout.ts](../../src/layout/layout.ts)).

### MEDIUM: Ignoring or narrowing away link targets and marker files

Files left out by `ignores`, by `.gitattributes` or by `wism <pathspec>` are not in the graph. A Markdown link to such a file becomes a `link-target` finding, and a narrowed run that leaves out a workspace's `package.json` does not see that workspace as a kind. Narrow to whole workspaces, and do not ignore files that tracked documents link to ([section.ts](../../src/section.ts), [lint.ts](../../src/lint.ts)).

### MEDIUM: Expecting `ignores` from `lint()`

`lint({ root, files, config })` from `@r_masseater/wism` lints exactly the `files` it receives; only the `wism` command turns `ignores` into git pathspecs. When calling `lint` from code, pass `wismPathspecs({ config })` from the same package to `git ls-files -co --exclude-standard -z --` and lint the files it lists ([lint.ts](../../src/lint.ts), [section.ts](../../src/section.ts)).

### MEDIUM: Assuming a run without findings checked something

With no `vite.config.*` in the current directory, no `wism` section or no enabled rule, `wism` prints nothing and exits 0 ([lint.ts](../../src/lint.ts), [cli.test.ts](../../src/cli.test.ts)).

## Completion

- `wism` exits 0, or prints only the warnings you chose.
- Add a stray `stray.ts` at the root of one configured workspace and run `wism`: it reports `structure/placement` for that file. If it does not, the kind's `paths` or marker do not match; fix them and remove the file.
- A `wism` run that fails with `rules that no configured plugin defines` names the rule ids to correct.

## 出典

- [README](../../README.md)
- [preset.ts](../../src/presets/preset.ts)
- [kind presets](../../src/kind/presets.ts)
- [layout.ts](../../src/layout/layout.ts)
- [placement.ts](../../src/check-placement/placement.ts)
- [imports.ts](../../src/check-imports/imports.ts)
- [resolve.ts](../../src/rule/resolve.ts)
- [lint.ts](../../src/lint.ts)
- [section.ts](../../src/section.ts)
- [preset.test.ts](../../src/presets/preset.test.ts)
- [cli.test.ts](../../src/cli.test.ts)
