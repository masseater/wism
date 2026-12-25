# Lint the layout of a monorepo

The repository keeps TypeScript workspaces (each with a `package.json`) and Rust crates (each with a `Cargo.toml`) directly under `libs/`, and Agent Skills under `skills/`. Each workspace may hold a `fixtures/` folder of deliberately broken sample projects.

Configure `@r_masseater/wism-rules` so that every structure check of the package runs as an error on the workspaces, crates and skills, except that an entry file may re-export everything with a wildcard. Nothing under a `fixtures/` folder may be linted.

## Check

The fixture tree and the expected findings are in [preset.test.fixture.ts](../../../src/structure/preset.test.fixture.ts). [preset.boundary.test.ts](../../../src/structure/preset.boundary.test.ts) grades a solution by running the `wism` check on a Git repository built from that tree, and shows that the mistakes the skill warns about fail the same assertion.
