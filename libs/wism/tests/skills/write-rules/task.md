# Keep test support out of production code

The repository lints with `@r_masseater/wism`. Its workspace `libs/kit` has a folder `libs/kit/src/testing` that holds helpers for tests, and `tsconfig.json` maps the alias `@test` to that folder's entry file.

Add a project rule `local/no-test-support` that reports, as an error, every import of a file in `libs/kit/src/testing` from a file that is neither a `*.test.ts` file nor itself inside that folder. Take the folder from the rule's options.

## Check

The fixture tree and the expected findings are in [lint.test.fixture.ts](../../../src/lint.test.fixture.ts). [lint.boundary.test.ts](../../../src/lint.boundary.test.ts) grades a solution by running the wism check on a Git repository built from that tree, and shows that the mistakes the skill warns about fail the same assertion.
