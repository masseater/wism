The repository keeps TypeScript workspaces (each with a `package.json`) and Rust crates (each with a `Cargo.toml`) directly under `libs/`, and Agent Skills under `skills/`. Each workspace may hold a `fixtures/` directory of deliberately broken sample projects.

Configure `@r_masseater/wism-rules` so that every check of the package, for the structure and for keeping code beside the code that uses it, runs as an error on the workspaces, crates and skills, except that an entry file may re-export everything with a wildcard. Nothing under a `fixtures/` directory may be linted.
