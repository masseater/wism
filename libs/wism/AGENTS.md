# @r_masseater/wism

This workspace is the linter for file structure and dependencies, and it holds no rule. The Rust core (`native/core`) only reads the tracked files and resolves their imports and `use` paths into one graph, which the napi addon (`native/node`) hands to TypeScript as one `Uint32Array` without copying. `src/linter.ts` defines the linter with `defineLinter` of `@r_masseater/vpa-lintframe`, and `src/lint.ts` runs the enabled TypeScript rules and Rust rules on that graph. A rule is written with `defineRule`, `definePlugin` and `nativePlugin`, which `src/index.ts` exports; the official rules are in `@r_masseater/wism-rules`.

- Keep rules out of this workspace, and keep its tests on plugins written in the tests.
- `native/blood` is the same core written in Blood, and the addon asks it first. Its `build.rs` builds it with the `blood` of `dependencies` in the root `vite.config.ts`. It borrows oxc and the messages of syntax errors from `native/core`, and it hands the whole run back to `native/core` when it meets a file it cannot decide. It is left out on Windows and in cross builds.
- `native/core/src/same_graph.rs` holds both cores to the same graph. Change both together.
- `crate/` is the Rust crate that rules written in Rust depend on. Change the `Graph` it reads and the edges that `src/lint.ts` writes together.
- Give Rust code tracing spans. When `OTEL_EXPORTER_OTLP_ENDPOINT` is set, the spans go under the caller's trace.
- Build the addon with `vp run native`. The tests depend on that task.
- `test-plugin/` is a Rust rule that the tests build and load.
