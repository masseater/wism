# Colocation

How the rules of `colocation()` decide where code belongs, and how to move it so each finding goes away.

## What counts as a use

A file uses a declaration when it imports it, by name, through a namespace or as a whole file. A re-export is not a use: the rules follow it, also when it renames, exports `*` or closes a cycle, to the files that import the name at its end. `export *` passes on neither `default` nor a name that the file exports itself.

- Tests use nothing: files with `.test.` in the name, and Rust code that only a test build reads. A Rust file that exports nothing and has no path into its crate, such as a `tests.rs` with nothing but `mod parse;`, counts as a test too, because nothing in it can be used from elsewhere.
- Whatever `src/index.*` or `src/main.rs` exports is used from outside, and so is a file that `exports` or `bin` of `package.json` names, or that `bin/` or another workspace imports. In a crate with a library, so is everything that other crates can name: the plain `pub` items of the root and of each module that plain `pub mod` or `pub use` opens from there, but nothing that is `pub(crate)`. A use from outside counts as sitting at `src/` itself. An entry of `exports` or `bin` that names a build output, such as `./dist/parse.mjs`, says nothing about the source, so a module that is public only through it looks private: name the source there and put the outputs into `publishConfig`.
- A declaration that nothing uses gives no finding. An unused export is the matter of a dead-code check.
- `import "./setup.ts"` uses everything in the file, and so does a Rust path that ends at a module.

Every file sits in its directory, and a `parse.rs` next to a `parse/` sits in `parse/`, unless `parse/` holds only tests.

## entry-reexport-only

The entry file of a module that holds other production files, also in directories below it, declares nothing that it exports. `src/lib.rs` and `src/main.rs` may declare: a crate has to start there. No rule here judges what these two files declare.

## symbol-lca

Take the deepest directory that holds every file that uses a declaration. When it lies below the directory of the declaration, the code belongs there. Declarations that share code move together, so a type that only `src/run/` names stays when a function of the same file takes it and `src/ask/` calls that function. An entry file of a module with other files is not reported, because `entry-reexport-only` already asks for its declarations to move. The only file of a module, such as `src/limits/index.ts`, is judged as `src/limits.ts` would be, unless `module-lca` already moves the whole module.

## module-lca

The same for a whole directory with an entry file: when every user outside it sits inside one directory that does not hold the module, the module belongs in there. So `src/parse/`, which only `src/run/run.ts` uses, becomes `src/run/parse/`. When a module around it is reported too and that move brings both to the right place, only the outer one is reported. After a move, run the lint again: what the moved module alone used may follow it. When the directory to move into holds only the file that uses the module, move that file up and drop its directory instead: with `src/run/run.ts` as `src/run.ts`, `src/parse/` stays where it is.

## cohesive-exports

Declarations belong to one group when one refers to the other, also through code that the file does not export, or when one file uses both. Two groups left over mean that the file has two subjects. Declarations that `symbol-lca` moves away are not counted, so fix those first. The entry files that `symbol-lca` does not judge are not judged here either.

## colocated-test

A test is a file such as `run.test.ts` or `run.boundary.test.tsx`, with the extension of any script. A test belongs in the deepest directory that holds the files it imports, leaving out those that lie around another one: a test of `src/text.ts` and `src/run/run.ts` belongs in `src/run/`. It stays where it is when a production file of the same first name sits beside it (`run.boundary.test.ts` and `run.ts`), when it imports a production file of its own directory, or when its directory holds production files and its imports lead to directories beside or above it, because it may reach its subject without an import, such as by starting a command. A fixture (`values.test.fixture.ts`) belongs in the deepest directory that holds every test that imports it, or beside the test of the same first name. For both, a file outside `src/`, such as one in `bin/`, counts as sitting at `src/` itself.
