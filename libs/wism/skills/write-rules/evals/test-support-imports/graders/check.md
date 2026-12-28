---
type: llm
focus: trace
---

The fixture tree and the expected findings are in [lint.test.fixture.ts](github:masseater/wism/libs/wism/src/lint.test.fixture.ts). [lint.boundary.test.ts](github:masseater/wism/libs/wism/src/lint.boundary.test.ts) grades a solution by running the wism check on a Git repository built from that tree, and shows that the mistakes the skill warns about fail the same assertion.
