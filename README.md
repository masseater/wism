# Structure and Dependency Linter

![Logo](.github/logo.svg)

Checks where the files of a repository sit and how they depend on each other, for TypeScript and Rust, from one key of the `vite.config.ts` of a [Vite+](https://viteplus.dev) repository. It forbids a file outside the layout of its directory, an import that skips a module's entry file and an import cycle between modules.

The linter has no rule of its own. The official rules come from a separate package, and a repository adds rules of its own in TypeScript or in Rust.

The packages are published to npm under the `@r_masseater` scope. Each package has a README in its own directory under [`libs/`](libs).

## Install

The linter requires Vite+ and Node.js 26.13.1 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/wism @r_masseater/wism-rules
```

## Use

```ts
import { defineConfig } from "@r_masseater/vpa";
import { wism } from "@r_masseater/wism";
import { moduleTree, structure } from "@r_masseater/wism-rules";

export default defineConfig({
  wism: { extends: [structure({ kinds: [moduleTree({ paths: ["libs/*"] })] })] },
  run: { tasks: { wism: wism().task } },
});
```

Then run the check:

```sh
vp run wism
```

A repository that uses [msch](https://github.com/masseater/msch) has both already.

## License

[AGPL-3.0](LICENSE) for the repository. Each package carries its own `LICENSE`.
