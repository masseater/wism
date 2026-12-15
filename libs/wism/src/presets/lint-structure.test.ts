import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lint, wismPathspecs } from "@r_masseater/wism";
import type { Diagnostic, WismConfig, WismError } from "@r_masseater/wism";
import { moduleTree, skill, structure } from "@r_masseater/wism/presets";
import type { Kind } from "@r_masseater/wism/presets";
import {
  Array as Arr,
  Effect,
  FileSystem,
  ManagedRuntime,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { afterAll, describe, expect, test } from "vite-plus/test";

import { LINT_STRUCTURE_EXPECTED, LINT_STRUCTURE_TREE } from "./lint-structure.test.fixture.ts";

/** @hime5 wism.test.lint-structure.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 wism.test.lint-structure.timeout */
const TIMEOUT = 60_000;

const lines = (diagnostics: readonly Diagnostic[]): readonly string[] =>
  pipe(
    diagnostics,
    Arr.map(
      ({ severity, rule, path: file, line }) => `${severity} ${rule} ${file}:${String(line)}`,
    ),
  );

const graded = (
  config: WismConfig,
): Effect.Effect<
  readonly string[],
  WismError | PlatformError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> =>
  Effect.gen(function* grade() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "wism-skill-" });
    yield* Effect.forEach(
      Rec.toEntries(LINT_STRUCTURE_TREE),
      ([name, text]) => {
        const file = path.join(root, name);
        return fileSystem
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(Effect.andThen(fileSystem.writeFileString(file, text)));
      },
      { concurrency: 1, discard: true },
    );
    yield* spawner.string(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    const listed = yield* spawner.string(
      ChildProcess.make(
        "git",
        ["ls-files", "-co", "--exclude-standard", "-z", "--", ...wismPathspecs({ config })],
        { cwd: root },
      ),
    );
    const files = pipe(Str.split(listed, "\0"), Arr.filter(Str.isNonEmpty));
    const diagnostics = yield* lint({ root, files, config });
    return lines(diagnostics);
  }).pipe(Effect.scoped);

const kinds = (): readonly Kind[] => [
  moduleTree({ paths: ["libs/*"] }),
  moduleTree({ paths: ["libs/*"], language: "rust" }),
  skill(),
];

const correct = (): WismConfig => {
  const layout = structure({ kinds: kinds(), ignores: ["**/fixtures/**"] });
  return { ...layout, rules: { ...layout.rules, "structure/link-target": "warn" } };
};

const replacedRules = (): WismConfig => {
  const layout = structure({ kinds: kinds(), ignores: ["**/fixtures/**"] });
  return { ...layout, rules: { "structure/link-target": "warn" } };
};

const bareRuleName = (): WismConfig => {
  const layout = structure({ kinds: kinds(), ignores: ["**/fixtures/**"] });
  return { ...layout, rules: { ...layout.rules, "link-target": "warn" } };
};

const trailingSlash = (): WismConfig => {
  const layout = structure({
    kinds: [
      moduleTree({ paths: ["libs/*/"] }),
      moduleTree({ paths: ["libs/*/"], language: "rust" }),
      skill(),
    ],
    ignores: ["**/fixtures/**"],
  });
  return { ...layout, rules: { ...layout.rules, "structure/link-target": "warn" } };
};

describe("skill task: lint-structure", () => {
  test(
    "the documented config reports every structure rule and warns on links",
    () =>
      Effect.gen(function* correctRun() {
        const found = yield* graded(correct());

        expect(found).toStrictEqual(LINT_STRUCTURE_EXPECTED);
      }).pipe(services.runPromise),
    TIMEOUT,
  );

  test.fails(
    "replacing the preset's rules turns the other rules off",
    () =>
      Effect.gen(function* replacedRulesRun() {
        const found = yield* graded(replacedRules());

        expect(found).toStrictEqual(LINT_STRUCTURE_EXPECTED);
      }).pipe(services.runPromise),
    TIMEOUT,
  );

  test.fails(
    "a rule named without its plugin fails the run",
    () =>
      Effect.gen(function* bareRuleNameRun() {
        const found = yield* graded(bareRuleName());

        expect(found).toStrictEqual(LINT_STRUCTURE_EXPECTED);
      }).pipe(services.runPromise),
    TIMEOUT,
  );

  test.fails(
    "paths with a trailing slash match no workspace",
    () =>
      Effect.gen(function* trailingSlashRun() {
        const found = yield* graded(trailingSlash());

        expect(found).toStrictEqual(LINT_STRUCTURE_EXPECTED);
      }).pipe(services.runPromise),
    TIMEOUT,
  );
});
