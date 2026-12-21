# Structure and Dependency Linter

![Logo](logo.svg)

Checks where the files of a repository sit and how they depend on each other, for TypeScript, Rust and Markdown, from one key of the `vite.config.ts` of a [Vite+](https://viteplus.dev) repository. It forbids a file outside the layout of its directory, an import that skips a module's entry file, an import cycle between modules and a Markdown link to a file that does not exist.

The linter has no rule of its own. The official rules come from a separate package, and a repository adds rules of its own in TypeScript or in Rust.

The packages are published to npm under the `@r_masseater` scope. Each package has a README in its own directory under [`libs/`](libs).

## License

[AGPL-3.0](LICENSE) for the repository. Each package carries its own `LICENSE`.
