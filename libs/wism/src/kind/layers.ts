import { Array as Arr } from "effect";

import type { Layers } from "./types.ts";

/** Tells whether a layer is in one of the lists of a layout. */
const listed =
  (pick: (layers: Layers) => readonly string[] | undefined) =>
  (layers: Layers) =>
  (layer: string): boolean =>
    Arr.contains(pick(layers) ?? [], layer);

/** Tells whether a layer is split into slices. */
export const isSliced = listed((layers) => layers.sliced);

/** Tells whether a layer is split into segments. */
const isSegmented = listed((layers) => layers.segmented);

/** Tells whether a layer is split into slices or segments. */
export const isParted =
  (layers: Layers) =>
  (layer: string): boolean =>
    isSliced(layers)(layer) || isSegmented(layers)(layer);

/** Tells whether a directory name is a layer of the layout. */
export const isLayer = listed((layers) => layers.order);
