import { joinAll, matcher, segments, stem } from "@r_masseater/path-kit";
import type { Matcher } from "@r_masseater/path-kit";
import { Array as Arr, Option, pipe } from "effect";

import { isLayer, isParted } from "#/kind/index.ts";
import type { Layers } from "#/kind/index.ts";

/** Where a file sits relative to a directory's layers. */
export type Position =
  | { readonly type: "ignored" }
  | { readonly type: "outside" }
  | { readonly type: "root" }
  | { readonly type: "loose" }
  | { readonly type: "unknownLayer"; readonly layer: string }
  | {
      readonly type: "layer";
      readonly layer: string;
      readonly slice: Option.Option<string>;
      readonly inner: Option.Option<string>;
    };

/** A file that sits in a layer, with its slice and the path inside it. */
export type LayerPosition = Extract<Position, { readonly type: "layer" }>;

/** Compiled globs of a layered layout: its files, loose files, entries and open directories. */
export interface LayerGlobs {
  readonly files: Matcher;
  readonly loose: Matcher;
  readonly entries: Matcher;
  readonly open: Matcher;
}

/** What placing a path in layers needs: the layers, their globs and how to recognize a slice. */
export interface Scope {
  readonly layers: Layers;
  readonly globs: LayerGlobs;
  readonly isSlice: (path: string) => boolean;
}

/**
 * One path segment.
 * @hime5 wism.position.one
 */
const ONE = 1;

/**
 * Position of a file the layout does not cover.
 * @hime5 wism.position.ignored
 */
export const IGNORED: Position = { type: "ignored" };

/**
 * Position of a file outside the layers directory.
 * @hime5 wism.position.outside
 */
export const OUTSIDE: Position = { type: "outside" };

/**
 * Position of a file allowed directly in the layers directory.
 * @hime5 wism.position.root
 */
const ROOT: Position = { type: "root" };

/**
 * Position of a module that sits directly in the layers directory.
 * @hime5 wism.position.loose
 */
const LOOSE: Position = { type: "loose" };

/** Builds the position of a file in a layer. */
const layerAt = (
  layer: string,
  slice: Option.Option<string> = Option.none(),
  inner: Option.Option<string> = Option.none(),
): Position => ({ type: "layer", layer, slice, inner });

/** Compiles the globs of a layered layout. */
export const globsOf = (layers: Layers): LayerGlobs => ({
  files: matcher(layers.files),
  loose: matcher(layers.loose ?? []),
  entries: matcher(layers.entries ?? []),
  open: matcher(layers.open ?? []),
});

/** Finds the slice a file sits in, which may span several directories. */
const sliceOf = (
  layer: string,
  tail: readonly string[],
  isSlice: (path: string) => boolean,
): LayerPosition => {
  const end = pipe(
    Arr.range(ONE, tail.length - ONE),
    Arr.findFirst((count) => isSlice(joinAll([layer, ...Arr.take(tail, count)]))),
    Option.getOrElse(() => ONE),
  );
  return {
    type: "layer",
    layer,
    slice: Option.some(joinAll(Arr.take(tail, end))),
    inner: Option.some(joinAll(Arr.drop(tail, end))),
  };
};

/** Places a file that sits directly in the layers directory. */
const locateSingle = ({ layers, globs }: Scope, single: string): Position => {
  if (globs.loose(single)) {
    return ROOT;
  }
  if (layers.moduleFiles !== true) {
    return LOOSE;
  }
  const name = stem(single);
  if (isLayer(layers)(name)) {
    return layerAt(name);
  }
  return { type: "unknownLayer", layer: name };
};

/** Places a file in a layer that is split into slices or segments. */
const locateParted = (
  scope: Scope,
  layer: string,
  tail: Arr.NonEmptyReadonlyArray<string>,
): Position => {
  const [only, ...more] = tail;
  const modules = scope.layers.moduleFiles === true;
  if (Arr.isReadonlyArrayNonEmpty(more) && modules) {
    return layerAt(layer, Option.some(only), Option.some(joinAll(more)));
  }
  if (Arr.isReadonlyArrayNonEmpty(more)) {
    return sliceOf(layer, tail, scope.isSlice);
  }
  if (modules) {
    return layerAt(layer, Option.some(stem(only)));
  }
  return layerAt(layer, Option.some(stem(only)), Option.some(only));
};

/** Places a path below the layers directory. */
export const locateRest =
  (scope: Scope) =>
  (rest: string): Position => {
    const [layer, ...tail] = segments(rest);
    if (!Arr.isReadonlyArrayNonEmpty(tail)) {
      return locateSingle(scope, layer);
    }
    if (!isLayer(scope.layers)(layer)) {
      return { type: "unknownLayer", layer };
    }
    if (!isParted(scope.layers)(layer)) {
      return layerAt(layer);
    }
    return locateParted(scope, layer, tail);
  };

/** Reads a position as a layer position, if the file sits in a layer. */
export const asLayer = (position: Position): Option.Option<LayerPosition> =>
  pipe(
    Option.some(position),
    Option.filter((value): value is LayerPosition => value.type === "layer"),
  );
