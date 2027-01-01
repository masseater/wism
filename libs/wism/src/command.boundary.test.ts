import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { testRepository } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { wism } from "./index.ts";

/** @hime5 wism.test.command.bin */
const BIN = new URL("../bin/wism.ts", import.meta.url).pathname;

/** @hime5 wism.test.command.entry */
const ENTRY = new URL("./index.ts", import.meta.url).href;

/** @hime5 wism.test.command.config */
const CONFIG = `import { definePlugin, defineRule } from "${ENTRY}";

const shallow = defineRule({
  meta: { description: "Nothing sits in deep/" },
  check: ({ files, report }) => {
    for (const file of files) {
      if (file.startsWith("deep/")) {
        report({ file, line: 2, column: 3, message: "sits in deep/" });
      }
    }
  },
});

export default {
  wism: {
    plugins: { local: definePlugin({ rules: { shallow } }) },
    rules: { "local/shallow": "error" },
  },
};
`;

/** @hime5 wism.test.command.failed-exit */
const FAILED_EXIT = 1;

/** @hime5 wism.test.command.reported */
const REPORTED: readonly string[] = ["local/shallow", "sits in deep/", "deep/notes.md:2:3"];

const printsAll =
  (expected: readonly string[]) =>
  (output: string): boolean =>
    pipe(
      expected,
      Arr.every((part) => Str.includes(part)(output)),
    );

layer(fixtureLayer)("the wism command", (it) => {
  it.effect("fails with the finding of a rule from the wism key, and passes without one", () =>
    Effect.gen(function* checks() {
      const { root, write } = yield* testRepository(wism(), { "vite.config.ts": CONFIG });
      const command = run(process.execPath, [BIN], { cwd: root });

      yield* command;
      yield* write({ "deep/notes.md": "one\ntwo\n" });
      const failed = yield* Effect.flip(command);

      deepStrictEqual(failed.code, FAILED_EXIT);
      assertTrue(printsAll(REPORTED)(failed.output));
    }),
  );

  it.effect("lists the rules that are on", () =>
    Effect.gen(function* lists() {
      const { root } = yield* testRepository(wism(), { "vite.config.ts": CONFIG });
      const output = yield* run(process.execPath, [BIN, "--rules"], { cwd: root });

      assertTrue(printsAll(["local/shallow", "Nothing sits in deep/"])(output));
    }),
  );
});
