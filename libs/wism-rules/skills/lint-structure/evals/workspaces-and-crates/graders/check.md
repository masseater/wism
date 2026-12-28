---
type: llm
focus: trace
---

The fixture tree and the expected findings are in [preset.test.fixture.ts](github:masseater/wism/libs/wism-rules/src/structure/preset.test.fixture.ts). [preset.boundary.test.ts](github:masseater/wism/libs/wism-rules/src/structure/preset.boundary.test.ts) grades a solution by running the `wism` check on a Git repository built from that tree, and shows that the mistakes the skill warns about fail the same assertion.
