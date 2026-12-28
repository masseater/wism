The repository lints with `@r_masseater/wism`. Its workspace `libs/kit` has a folder `libs/kit/src/testing` that holds helpers for tests, and `tsconfig.json` maps the alias `@test` to that folder's entry file.

Add a project rule `local/no-test-support` that reports, as an error, every import of a file in `libs/kit/src/testing` from a file that is neither a `*.test.ts` file nor itself inside that folder. Take the folder from the rule's options.
