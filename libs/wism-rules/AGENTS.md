# @r_masseater/wism-rules

This workspace holds the official rules of wism. `src/structure` builds the `structure` plugin and the settings that `structure()` returns, from the checks in `src/check-placement` and `src/check-modules`, over the directory kinds in `src/kind` and the layout in `src/layout`.

- Write the rules with the API that `@r_masseater/wism` exports and nothing else from it, as a repository's own rules do. The rules run in TypeScript on the graph and need no native build.
- No rule is enabled by default. A repository enables the plugin through `extends`.
- The plugin name `structure` is chosen in `structure()`, not in the plugin.
- What differs between TypeScript and Rust in the imports lives in `src/check-modules/crossings.ts`; the rules after it read crossings and know no language.
- Test the rules through `src/index.ts`, and compare whole findings.
