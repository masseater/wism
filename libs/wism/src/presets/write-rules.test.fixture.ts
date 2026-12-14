/** @hime5 wism.test.write-rules.write-rules-tree */
export const WRITE_RULES_TREE: Readonly<Record<string, string>> = {
  "libs/kit/package.json": `{ "name": "kit" }\n`,
  "libs/kit/tsconfig.json": `{ "compilerOptions": { "paths": { "@test": ["./src/testing/index.ts"] } } }\n`,
  "libs/kit/kit.ts": "export const loose = 1;\n",
  "libs/kit/src/index.ts": `export { run } from "./run/index.ts";\nexport { job } from "./job/index.ts";\n`,
  "libs/kit/src/run/index.ts": `import { seed } from "@test";\nexport const run = () => seed;\n`,
  "libs/kit/src/run/run.test.ts": `import { seed } from "@test";\nimport { run } from "./index.ts";\nexport const checked = run() === seed;\n`,
  "libs/kit/src/job/index.ts": `import { value } from "../value/index.ts";\nimport { seed } from "../testing/index.ts";\nexport const job = value + seed;\n`,
  "libs/kit/src/value/index.ts": "export const value = 1;\n",
  "libs/kit/src/testing/index.ts": `export { seed } from "./seed.ts";\n`,
  "libs/kit/src/testing/seed.ts": "export const seed = 1;\n",
};

/** @hime5 wism.test.write-rules.write-rules-expected */
export const WRITE_RULES_EXPECTED: readonly string[] = [
  "error structure/placement libs/kit/kit.ts:1",
  "error local/no-test-support libs/kit/src/job/index.ts:2",
  "error local/no-test-support libs/kit/src/run/index.ts:1",
];
