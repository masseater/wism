# Module tree imports

How `structure/public-api`, `structure/wildcard-export` and `structure/module-cycle` judge an import inside one module tree, and how to move code so each finding goes away.

## Which imports are checked

Only imports inside one module tree are checked: a TypeScript import whose target sits in the same workspace, or a Rust path inside the same crate. A file belongs to the nearest workspace or crate above it, also when it sits in a skill inside that workspace. Imports of another workspace or another crate are left alone. Installed packages, `node:` modules and imports that resolve to no file are not in the graph at all. Path aliases from the nearest `tsconfig.json` and `imports` subpaths of `package.json` (such as `#/*`) resolve to their files and are checked like relative imports.

## public-api in TypeScript

Take the directories of the importing file and of the imported file below `src/`, and drop the directories they share. What remains of the imported file's directories decides:

| Directories left on the imported side | Passes when                                                  |
| ------------------------------------- | ------------------------------------------------------------ |
| none                                  | always: a file of the same directory or of a directory above |
| one                                   | the imported file is that directory's `index.*`              |
| two or more                           | never, even when the imported file is an `index.*`           |

So `src/index.ts` may import `./parse/index.ts` but not `./parse/read.ts` or `./parse/lex/index.ts`. Export `lex` from `src/parse/index.ts` and import it from there. A file in `bin/` counts as sitting at `src/` itself, so `bin/kit.ts` may import `../src/index.ts`, `../src/cli.ts` or `../src/run-kit/index.ts`, but not `../src/run-kit/run.ts`. The `exports` and `bin` of `package.json` count as sitting at `src/` too: `"./src/parse/index.ts"` passes and `"./src/parse/lex.ts"` is a finding. A test next to its code imports any file of its own directory. In a workspace whose tree is the workspace itself, such as a plugin, `skills/greet/scripts/run.ts` reaches `hooks/lib/secret.ts` two directories down, so the code that hooks and skills share belongs in a module such as `config/index.ts` of the workspace.

## public-api in Rust

The `mod` declarations of a crate, with their `#[path]`, say which file is which module. A module written inside a file is part of that file: `crate::parse::names::MAX` passes where `crate::parse::MAX` passes when `parse.rs` holds `pub mod names { … }`. A file that is several modules is judged as each of them. The files of `src/bin` are not checked. Both the names of a `use` and the paths written in the code count, with or without `crate`, `self` or `super` in front, and also inside macros. The target of a path is the file of the last module that it names, and a path to a module whose file is missing is not checked. A path may reach one module below the shared module, never two: from `lib.rs`, `use crate::parse::Token;` passes, and `use crate::parse::lex::Token;`, `pub use parse::lex::Token;` and `parse::lex::run()` fail. So does `use crate::parse::lex;`, which names the module itself, unless `lex` is private and `parse/mod.rs` exports something else of that name, such as a function `lex`. Re-export the items with `pub use lex::Token;` in `parse/mod.rs`.

## wildcard-export

In TypeScript the rule reports `export * from` and `export * as name from` in an `index.*` file inside the tree, also when written as `import * as name` with `export { name }`; other files may re-export `*`. In Rust it reports every `pub use ...::*` of a module of the crate, also `pub(crate) use`; a private `use ...::*`, also written `pub(self) use`, passes, and so does a wildcard of another crate. Replace the wildcard with the names other modules use.

## module-cycle

For each import the rule looks at the directory that both files share and takes, on each side, the first directory below it, or the file itself when it sits directly in the shared directory. Those are the modules of that shared directory. When the modules of one directory reach each other through imports, every import on the cycle is reported, with the members and the directory in the message. Two plain files of the same directory that import each other are a cycle too. An `index.*` file stands for its directory and is no module of it, so an import between it and a file next to it closes no cycle; in Rust the same holds for a module and the modules below it. The crates of one package, such as `src/lib.rs` and `src/main.rs`, are apart: a cycle needs imports of one crate. Tests are files of the graph like any other: a `*.test.ts` in `src/a/` that imports `src/b/index.ts` adds the step `a` to `b`, and closes a cycle when `b` already reaches `a`, so a test that needs several modules belongs in the module that already imports them. Move what the members share into a new sibling module that each of them imports, and keep imports in one direction.

## layered-tree

A first directory below `src/` named after a layer (`app`, `processes`, `pages`, `widgets`, `features`, `entities`, `shared`) or a role (`utils`, `types`, `helpers`, `lib`, `model`) says nothing about what it does, and every file in it is a finding. Move every module in such a directory up to `src/<what-it-does>/`, and fix the imports through the new entry files.
