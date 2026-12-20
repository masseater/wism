# @r_masseater/wism

This workspace is the linter for file structure and dependencies, and it holds no rule. The Rust core (`native/core`) only reads the tracked files and resolves their imports, `use` paths and Markdown links into one graph, which the napi addon (`native/node`) hands to TypeScript as one `Uint32Array` without copying. `src/linter.ts` defines the linter with `defineLinter` of `@r_masseater/vpa-lintframe`, and `src/lint.ts` runs the enabled TypeScript rules and Rust rules on that graph. A rule is written with `defineRule`, `definePlugin` and `nativePlugin`, which `src/index.ts` exports; the official rules are in `@r_masseater/wism-rules`.

- Keep rules out of this workspace, and keep its tests on plugins written in the tests.
- `crate/` is the Rust crate that rules written in Rust depend on. Change the `Graph` it reads and the `GraphEdge` that `src/lint.ts` writes together.
- Give Rust code tracing spans. When `OTEL_EXPORTER_OTLP_ENDPOINT` is set, the spans go under the caller's trace.
- Build the addon with `vp run native`. The tests depend on that task.
- `test-plugin/` is a Rust rule that the tests build and load.
