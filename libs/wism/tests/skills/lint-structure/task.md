# Lint the layout of a monorepo

The repository keeps TypeScript workspaces (each with a `package.json`) and Rust crates (each with a `Cargo.toml`) directly under `libs/`, and Agent Skills under `skills/`. Each workspace may hold a `fixtures/` folder of deliberately broken sample projects.

Configure `@r_masseater/wism` so that every structure check of the package runs as an error on the workspaces, crates and skills, except that a Markdown link to a missing file is only a warning. Nothing under a `fixtures/` folder may be linted.

## Check

The fixture tree and the expected findings are in [lint-structure.test.fixture.ts](../../../src/presets/lint-structure.test.fixture.ts). [lint-structure.test.ts](../../../src/presets/lint-structure.test.ts) grades a solution by listing the files as the `wism` command does and running `lint`, and shows that the mistakes the skill warns about fail the same assertion.
