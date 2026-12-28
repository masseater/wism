import type { installAll } from "@r_masseater/vpa";
import { loadAddon } from "@r_masseater/vpa-lintframe/addon";
import { Predicate } from "effect";
import type { Effect } from "effect";

import { failedWith } from "#/errors.ts";

type ToolError = Effect.Error<typeof installAll>;

export { decodeGraph } from "./graph.ts";

/** @hime5 wism.native.native */
export interface Native {
  readonly collect: (root: string, files: readonly string[]) => Uint32Array;
  readonly startSpans: () => void;
  readonly takeSpans: () => string;
}

const isNative = (value: unknown): value is Native =>
  Predicate.hasProperty(value, "collect") &&
  Predicate.isFunction(value.collect) &&
  Predicate.hasProperty(value, "startSpans") &&
  Predicate.isFunction(value.startSpans) &&
  Predicate.hasProperty(value, "takeSpans") &&
  Predicate.isFunction(value.takeSpans);

/**
 * @hime5 wism.native.addon
 * @stability experimental
 */
export const native: Effect.Effect<Native, ToolError> = loadAddon({
  packageName: "@r_masseater/wism",
  binary: "wism",
  from: import.meta.url,
  isAddon: isNative,
  failWith: failedWith,
});
