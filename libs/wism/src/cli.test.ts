import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { waitForSpans } from "@r_masseater/workers-otel/vitest-otlp";
import type { ReceivedSpan } from "@r_masseater/workers-otel/vitest-otlp";
import {
  Array as Arr,
  Effect,
  FileSystem,
  ManagedRuntime,
  Path,
  Record as Rec,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { afterAll, expect, test } from "vite-plus/test";

/**
 * Exit status of a run without errors.
 * @hime5 wism.test.cli.passed
 */
const PASSED = 0;

/**
 * Exit status of a run that found errors.
 * @hime5 wism.test.cli.failed
 */
const FAILED = 1;

/**
 * Time allowed for a test that spawns the command and git.
 * @hime5 wism.test.cli.timeout
 */
const CLI_TIMEOUT = 120_000;

/**
 * Count of misplaced scripts in the fixture repository.
 * @hime5 wism.test.cli.misplaced-count
 */
const MISPLACED_COUNT = 2;

/**
 * Node runtime shared by the command tests.
 * @hime5 wism.test.cli.services
 */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/**
 * Inline plugin source with one rule reporting TypeScript files outside src.
 * @hime5 wism.test.cli.plugin-source
 */
const PLUGIN = `{ rules: { "outside-src": { meta: { description: "Scripts sit in src/" }, check: ({ files, report }) => { for (const path of files) { if (path.endsWith(".ts") && !path.includes("/src/")) { report({ path, message: "sits outside src/." }); } } } } } }`;

/** Vite config source that enables the inline rule at a severity, with extra section text. */
const configWith = (section: string, severity = "error"): string =>
  `export default {\n  wism: {\n    plugins: { local: ${PLUGIN} },\n    rules: { "local/outside-src": "${severity}" },\n    ${section}\n  },\n};\n`;

/**
 * Two workspaces, each with one script outside src.
 * @hime5 wism.test.cli.misplaced-tree
 */
const MISPLACED: Readonly<Record<string, string>> = {
  "libs/kit/package.json": "{}\n",
  "libs/kit/src/index.ts": "export const ok = 1;\n",
  "libs/kit/kit.ts": "export const loose = 1;\n",
  "libs/other/package.json": "{}\n",
  "libs/other/other.ts": "export const loose = 1;\n",
};

/** Decodes a byte stream into one string. */
const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

/** Output and exit status of one command run. */
interface Ran {
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number;
}

/**
 * Result of a run with no output that passes.
 * @hime5 wism.test.cli.clean-run
 */
const CLEAN: Ran = { stdout: "", stderr: "", status: PASSED };

/** Writes files under a root, creating their folders. */
const writeTree = (
  root: string,
  tree: Readonly<Record<string, string>>,
): Effect.Effect<void, PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* write() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* Effect.forEach(
      Rec.toEntries(tree),
      ([name, text]) => {
        const file = path.join(root, name);
        return fileSystem
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(Effect.andThen(fileSystem.writeFileString(file, text)));
      },
      { concurrency: 1, discard: true },
    );
  });

/** Runs the command in a temporary git repository with the given files and arguments. */
const run = (
  tree: Readonly<Record<string, string>>,
  args: readonly string[] = [],
): Effect.Effect<
  Ran,
  PlatformError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> =>
  Effect.gen(function* cli() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "wism-cli-" });
    yield* writeTree(root, tree);
    yield* ChildProcess.make("git", ["init", "-q"], { cwd: root, stdin: "ignore" }).pipe(
      Effect.flatMap((handle) => handle.exitCode),
    );
    const bin = path.join(import.meta.dirname, "..", "bin", "wism.ts");
    const handle = yield* ChildProcess.make(process.execPath, [bin, ...args], {
      cwd: root,
      extendEnv: true,
    });
    const [stdout, stderr, status] = yield* Effect.all(
      [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
      { concurrency: "unbounded" },
    );
    const ran: Ran = { stdout, stderr, status: Number(status) };
    return ran;
  }).pipe(Effect.scoped);

/** Non-empty lines of the command output. */
const linesOf = (stdout: string): readonly string[] =>
  pipe(Str.trimEnd(stdout), Str.split("\n"), Arr.filter(Str.isNonEmpty));

test(
  "passes a repository without findings",
  () =>
    Effect.gen(function* clean() {
      const ran = yield* run({
        "vite.config.mjs": configWith(""),
        "libs/kit/package.json": "{}\n",
        "libs/kit/src/index.ts": "export const ok = 1;\n",
      });

      expect(ran).toStrictEqual(CLEAN);
    }).pipe(services.runPromise),
  CLI_TIMEOUT,
);

test(
  "prints one line per finding and fails on errors",
  () =>
    Effect.gen(function* errors() {
      const ran = yield* run({ "vite.config.mjs": configWith(""), ...MISPLACED });

      expect(ran.status).toBe(FAILED);
      expect(linesOf(ran.stdout)).toStrictEqual([
        "libs/kit/kit.ts:1:1 error local/outside-src sits outside src/.",
        "libs/other/other.ts:1:1 error local/outside-src sits outside src/.",
      ]);
    }).pipe(services.runPromise),
  CLI_TIMEOUT,
);

test(
  "passes when every finding is a warning",
  () =>
    Effect.gen(function* warnings() {
      const ran = yield* run({
        "vite.config.mjs": configWith("", "warn"),
        ...MISPLACED,
      });

      expect(ran.status).toBe(PASSED);
      expect(linesOf(ran.stdout)).toHaveLength(MISPLACED_COUNT);
    }).pipe(services.runPromise),
  CLI_TIMEOUT,
);

test(
  "lints only the given paths and skips ignored and vendored files",
  () =>
    Effect.gen(function* narrowed() {
      const ran = yield* run(
        {
          "vite.config.mjs": configWith(`ignores: ["libs/kit/kit.ts"],`),
          ".gitattributes": "libs/vendor/** linguist-vendored\n",
          "libs/vendor/package.json": "{}\n",
          "libs/vendor/vendor.ts": "export const loose = 1;\n",
          ...MISPLACED,
        },
        ["libs/kit", "libs/vendor"],
      );

      expect(ran).toStrictEqual(CLEAN);
    }).pipe(services.runPromise),
  CLI_TIMEOUT,
);

test(
  "lints nothing without a config",
  () =>
    Effect.gen(function* unconfigured() {
      const ran = yield* run(MISPLACED);

      expect(ran).toStrictEqual(CLEAN);
    }).pipe(services.runPromise),
  CLI_TIMEOUT,
);

/** Tells whether a received span is the lint span of the wism service. */
const isLint = (span: ReceivedSpan): boolean =>
  span.resource["service.name"] === "wism" && span.name === "wism.lint";

test(
  "traces the lint",
  () =>
    Effect.gen(function* traced() {
      yield* run({ "vite.config.mjs": configWith(""), ...MISPLACED });
      const spans = yield* waitForSpans({ where: isLint });

      expect(Arr.isReadonlyArrayNonEmpty(spans)).toBe(true);
    }).pipe(services.runPromise),
  CLI_TIMEOUT,
);
