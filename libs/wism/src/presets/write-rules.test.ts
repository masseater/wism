import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { matcher } from "@r_masseater/quinvaro/glob";
import { lint } from "@r_masseater/wism";
import type { Diagnostic, GraphEdge, Rule, WismConfig, WismError } from "@r_masseater/wism";
import { moduleTree, structure } from "@r_masseater/wism/presets";
import {
  Array as Arr,
  Effect,
  FileSystem,
  ManagedRuntime,
  Match,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect/PlatformError";
import { afterAll, describe, expect, test } from "vite-plus/test";

import { WRITE_RULES_EXPECTED, WRITE_RULES_TREE } from "./write-rules.test.fixture.ts";

/** @hime5 wism.test.write-rules.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 wism.test.write-rules.is-test */
const isTest = matcher(["**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"]);

/** @hime5 wism.test.write-rules.support-folder */
const SUPPORT_FOLDER = "libs/kit/src/testing";

const lines = (diagnostics: readonly Diagnostic[]): readonly string[] =>
  pipe(
    diagnostics,
    Arr.map(
      ({ severity, rule, path: file, line }) => `${severity} ${rule} ${file}:${String(line)}`,
    ),
  );

const graded = (
  config: WismConfig,
): Effect.Effect<readonly string[], WismError | PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* grade() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "wism-rule-" });
    yield* Effect.forEach(
      Rec.toEntries(WRITE_RULES_TREE),
      ([name, text]) => {
        const file = path.join(root, name);
        return fileSystem
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(Effect.andThen(fileSystem.writeFileString(file, text)));
      },
      { concurrency: 1, discard: true },
    );
    const diagnostics = yield* lint({ root, files: Rec.keys(WRITE_RULES_TREE), config });
    return lines(diagnostics);
  }).pipe(Effect.scoped);

/** @hime5 wism.test.write-rules.decode-folders */
const decodeFolders = Schema.decodeUnknownOption(Schema.Array(Schema.String));

const foldersOf = (value: unknown): readonly string[] =>
  Option.getOrElse(decodeFolders(value), (): readonly string[] => []);

const reachedOf = (edge: GraphEdge): string =>
  Match.value(edge.target).pipe(
    Match.when({ type: "file" }, ({ value }) => value),
    Match.orElse(() => ""),
  );

const byTarget: Rule = {
  meta: { description: "Only tests import test support files" },
  check: ({ edges, options, report }) => {
    const folders = foldersOf(options["folders"]);
    const inside = (file: string): boolean =>
      pipe(
        folders,
        Arr.some((folder) => Str.startsWith(`${folder}/`)(file)),
      );
    for (const edge of edges) {
      if (!isTest(edge.from) && !inside(edge.from) && inside(reachedOf(edge))) {
        report({
          path: edge.from,
          line: edge.line,
          column: edge.column,
          message: `imports ${edge.specifier}, a test support file. Only tests may import it.`,
        });
      }
    }
  },
};

const bySpecifier: Rule = {
  meta: { description: "Only tests import test support files" },
  check: ({ edges, report }) => {
    for (const edge of edges) {
      if (!isTest(edge.from) && Str.includes("/testing/")(edge.specifier)) {
        report({
          path: edge.from,
          line: edge.line,
          column: edge.column,
          message: "imports test support",
        });
      }
    }
  },
};

const layout = (): WismConfig => structure({ kinds: [moduleTree({ paths: ["libs/*"] })] });

const withRule = (rule: Rule): WismConfig => {
  const base = layout();
  return {
    ...base,
    plugins: { ...base.plugins, local: { rules: { "no-test-support": rule } } },
    rules: { ...base.rules, "local/no-test-support": ["error", { folders: [SUPPORT_FOLDER] }] },
  };
};

const registeredOnly = (): WismConfig => {
  const base = layout();
  return {
    ...base,
    plugins: { ...base.plugins, local: { rules: { "no-test-support": byTarget } } },
  };
};

const replacedPlugins = (): WismConfig => {
  const base = layout();
  return {
    ...base,
    plugins: { local: { rules: { "no-test-support": byTarget } } },
    rules: { ...base.rules, "local/no-test-support": ["error", { folders: [SUPPORT_FOLDER] }] },
  };
};

describe("skill task: write-rules", () => {
  test("a rule on resolved targets reports aliased and relative imports", () =>
    Effect.gen(function* correct() {
      const found = yield* graded(withRule(byTarget));

      expect(found).toStrictEqual(WRITE_RULES_EXPECTED);
    }).pipe(services.runPromise));

  test.fails("matching the written specifier misses the alias", () =>
    Effect.gen(function* specifier() {
      const found = yield* graded(withRule(bySpecifier));

      expect(found).toStrictEqual(WRITE_RULES_EXPECTED);
    }).pipe(services.runPromise));

  test.fails("a rule that is only registered never runs", () =>
    Effect.gen(function* registered() {
      const found = yield* graded(registeredOnly());

      expect(found).toStrictEqual(WRITE_RULES_EXPECTED);
    }).pipe(services.runPromise));

  test.fails("replacing the preset's plugins fails the run", () =>
    Effect.gen(function* replaced() {
      const found = yield* graded(replacedPlugins());

      expect(found).toStrictEqual(WRITE_RULES_EXPECTED);
    }).pipe(services.runPromise));
});
