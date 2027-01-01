---
type: llm
focus: trace
---

The fixture tree and the expected findings are in [rules.test.fixture.ts](github:masseater/wism/libs/wism-rules/src/rules.test.fixture.ts). [plugin.boundary.test.ts](github:masseater/wism/libs/wism-rules/src/structure/plugin.boundary.test.ts) grades a solution by running the `wism` check on a Git repository built from that tree, and shows that the mistakes the skill warns about fail the same assertion.
