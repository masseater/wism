# @r_masseater/wism

This workspace is the linter for file structure and dependencies, and it holds no rule. The Rust crates below `native/` only read the tracked files and resolve their imports and `use` paths into one graph: `script` reads TypeScript and JavaScript, `rust` reads Rust sources and `Cargo.toml` files, `graph` holds the types that both return, and `core` loads the files and packs the graph. The napi addon (`node`) hands it to TypeScript as one `Uint32Array` without copying. `src/linter.ts` defines the linter with `defineLinter` of `@r_masseater/vpa-lintframe`, and `src/lint.ts` runs the enabled TypeScript rules and Rust rules on that graph. A rule is written with `defineRule`, `definePlugin` and `nativePlugin`, which `src/index.ts` exports; the official rules are in `@r_masseater/wism-rules`.

- Keep rules out of this workspace, and keep its tests on plugins written in the tests.
- `crate/` is the Rust crate that rules written in Rust depend on. Change the `Graph` it reads and the edges that `src/native/graph.ts` builds together.
- Test how a source is read in `native/script/src/spec` and `native/rust/src/spec`, through the public function of that crate. `native/fixture` makes their files and prints edges.
- Give Rust code tracing spans. When `OTEL_TRACES_EXPORTER=otlp` and `OTEL_EXPORTER_OTLP_ENDPOINT` are set, the spans go under the caller's trace.
- Build the addon with `vp run native`. The tests depend on that task.
- `test-plugin/` is a Rust rule that reports what it was given. A test builds it and compares that with what a TypeScript rule got.
