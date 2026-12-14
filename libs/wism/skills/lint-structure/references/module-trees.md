# Module tree imports

How `structure/public-api`, `structure/wildcard-export` and `structure/module-cycle` judge an import inside one module tree, and how to move code so each finding goes away.

## Which imports are checked

Only imports between two files of the same kind instance are checked: a TypeScript import whose target sits in the same workspace, or a Rust `use` path inside the same crate. Imports of another workspace, of a package in `node_modules`, of `node:` modules, of an external crate, and relative imports that resolve to no file are not edges of the graph at all. Path aliases from the nearest `tsconfig.json` and `imports` subpaths of `package.json` (such as `#/*`) resolve to their files and are checked like relative imports.

## public-api in TypeScript

Take the folders of the importing file and of the imported file below `src/`, and drop the folders they share. What remains of the imported file's folders decides:

| Folders left on the imported side | Passes when                                            |
| --------------------------------- | ------------------------------------------------------ |
| none                              | always: a file of the same folder or of a folder above |
| one                               | the imported file is that folder's `index.*`           |
| two or more                       | never, even when the imported file is an `index.*`     |

So `src/index.ts` may import `./parse/index.ts` but not `./parse/read.ts` or `./parse/lex/index.ts`. Export `lex` from `src/parse/index.ts` and import it from there. A file in `bin/` counts as sitting at `src/` itself, so `bin/kit.ts` may import `../src/index.ts`, `../src/cli.ts` or `../src/run-kit/index.ts`, but not `../src/run-kit/run.ts`. A test next to its code imports any file of its own folder.

## public-api in Rust

`lib.rs` and `main.rs` are the crate root, `a/mod.rs` and `a.rs` are module `a`, and `src/bin/*.rs` are not checked. The target of a `use` path is the longest module that exists as a file. A path may reach one module below the shared module, never two: from `lib.rs`, `use crate::parse::Token;` passes and `use crate::parse::lex::Token;` fails. Re-export with `pub use self::lex::Token;` in `parse/mod.rs`.

## wildcard-export

In TypeScript the rule reports `export * from` and `export * as name from` in an `index.*` file inside the tree; other files may re-export `*`. In Rust it reports every `pub use ...::*`; a private `use ...::*` passes. Replace the wildcard with the names other modules use.

## module-cycle

For each import the rule looks at the folder that both files share and takes, on each side, the first folder below it, or the file itself when it sits directly in the shared folder. Those are the modules of that shared folder. When the modules of one folder reach each other through imports, every import on the cycle is reported, with the members and the folder in the message. Two plain files of the same folder that import each other are a cycle too. Tests are files of the graph like any other: a `*.test.ts` in `src/a/` that imports `src/b/index.ts` adds the step `a` to `b`, and closes a cycle when `b` already reaches `a`, so a test that needs several modules belongs in the module that already imports them. Move what the members share into a new sibling module that each of them imports, and keep imports in one direction.

## layered-tree and placement inside the tree

A first folder below `src/` named `app`, `processes`, `pages`, `widgets`, `features`, `entities` or `shared` is reported once, on the folder. A module tree has no layers: move every module in such a folder up to `src/<what-it-does>/`, and fix the imports through the new entry files.
