# @r_masseater/wism-rules

This workspace holds the official rules of wism. `src/plugin.ts` builds the `structure` plugin and the settings that `structure()` returns, from the checks in `src/check-placement` and `src/check-modules`, and the settings of `colocation()` from `src/check-colocation`, over the directory kinds in `src/kind` and the layout in `src/layout`.

- Write the rules with the API that `@r_masseater/wism` exports and nothing else from it, as a repository's own rules do. The rules run in TypeScript on the graph and need no native build.
- No rule is enabled by default. A repository enables the plugin through `extends`.
- The plugin name `structure` is chosen in `structure()`, not in the plugin.
- What differs between TypeScript and Rust in the imports lives in `src/check-modules/crossings.ts`; the rules after it read crossings and know no language.
- `src/check-colocation/production` turns the graph into the files without tests, where each one sits and which files use each declaration through any re-exports. It walks the re-exports in a loop, because their chains can be long and cyclic.
- The colocation rules take no option and no list of exceptions. When one reports good code, change what it reports.
- Test the rules through `src/index.ts`, and compare whole findings.
