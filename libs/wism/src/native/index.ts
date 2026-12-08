import { loadAddon } from "@r_masseater/lint-host";
import { Predicate } from "effect";
import type { Effect } from "effect";

import { failedWith } from "#/errors.ts";
import type { WismError } from "#/errors.ts";

/**
 * Settings passed to a native collection, such as the trace parent that links its spans to the
 * caller.
 */
export interface NativeOptions {
  readonly traceparent?: string;
}

/**
 * Functions the Rust addon exports: collecting the module graph of files and flushing its
 * telemetry.
 */
export interface Native {
  readonly collect: (root: string, files: readonly string[], options: NativeOptions) => Uint32Array;
  readonly flushTelemetry: () => Promise<void>;
}

/** Recognizes the loaded addon by the functions it must export. */
const isNative = (value: unknown): value is Native =>
  Predicate.hasProperty(value, "collect") &&
  Predicate.isFunction(value.collect) &&
  Predicate.hasProperty(value, "flushTelemetry") &&
  Predicate.isFunction(value.flushTelemetry);

/**
 * Loads the platform's Rust addon from the installed package, failing with a wism error when it is
 * missing.
 * @hime5 wism.native.addon
 */
export const native: Effect.Effect<Native, WismError> = loadAddon({
  packageName: "@r_masseater/wism",
  binary: "wism",
  from: import.meta.url,
  isAddon: isNative,
  failWith: failedWith,
});
export { decodeGraph, decodeNotUtf8 } from "./graph.ts";
