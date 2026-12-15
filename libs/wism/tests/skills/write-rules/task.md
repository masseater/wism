# Keep test support out of production code

The workspace `libs/kit` already lints its layout with the structure presets of `@r_masseater/wism`. Its folder `libs/kit/src/testing` holds helpers for tests, and `tsconfig.json` maps the alias `@test` to that folder's entry file.

Add a project rule `local/no-test-support` that reports, as an error, every import of a file in `libs/kit/src/testing` from a file that is neither a `*.test.ts` file nor itself inside that folder. Take the folder from the rule's options, and keep every structure rule running.

## Check

The fixture tree and the expected findings are in [write-rules.test.fixture.ts](../../../src/presets/write-rules.test.fixture.ts). [write-rules.test.ts](../../../src/presets/write-rules.test.ts) grades a solution with `lint`, and shows that the mistakes the skill warns about fail the same assertion.
