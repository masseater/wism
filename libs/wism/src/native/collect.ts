import { callAddon, exposes, loadAddon } from "@r_masseater/vpa-lintframe/addon";
import { Effect, pipe } from "effect";

import type { ToolError } from "#/rule/index.ts";

import { decodeGraph } from "./graph.ts";

/** @hime5 wism.collect.addon-exports */
interface Addon {
  readonly collect: (root: string, files: readonly string[]) => Uint32Array;
  readonly startSpans: () => void;
  readonly takeSpans: () => string;
}

const addon: Effect.Effect<Addon, ToolError> = loadAddon({
  packageName: "@r_masseater/wism",
  binary: "wism",
  from: import.meta.url,
  isAddon: exposes<Addon>(["collect", "startSpans", "takeSpans"]),
});

/** @stability experimental */
export const collectGraph = (
  root: string,
  files: readonly string[],
): Effect.Effect<ReturnType<ReturnType<typeof decodeGraph>>, ToolError> =>
  pipe(
    callAddon({
      addon,
      name: "wism",
      files: files.length,
      call: ({ collect }) => collect(root, files),
    }),
    Effect.flatMap((words) =>
      Effect.sync(() => decodeGraph(files)(words)).pipe(Effect.withSpan("wism.decode")),
    ),
  );
