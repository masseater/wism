import { baseName, below, matcher, segments } from "@r_masseater/path-kit";
import { Array as Arr, Equal, Option, pipe } from "effect";

import { isParted } from "./layers.ts";
import type { Kind, Layers, Tree } from "./types.ts";

/** @hime5 wism.kind-entries.command Recognizes a command file in bin, which is a public entry. */
const COMMAND = /^bin\/[^/]+$/u;

/** @hime5 wism.kind-entries.one A module directly in the tree directory is an entry. */
const ONE = 1;

/** @hime5 wism.kind-entries.two Depth of an entry file one directory into a layer or module. */
const TWO = 2;

/** @hime5 wism.kind-entries.three Depth of an entry file inside a slice. */
const THREE = 3;

const layeredEntry =
  (layers: Layers) =>
  (rest: string): boolean => {
    const parts = segments(rest);
    const entry = matcher(layers.entries ?? []);
    return (
      (parts.length === TWO && Equal.equals(Arr.head(parts), Arr.head(layers.order))) ||
      (parts.length === THREE &&
        Option.exists(Arr.head(parts), isParted(layers)) &&
        entry(baseName(rest))) ||
      matcher(layers.open ?? [])(rest)
    );
  };

const treeEntry =
  (tree: Tree) =>
  (rest: string): boolean => {
    const parts = segments(rest);
    return parts.length === ONE || (parts.length === TWO && matcher(tree.entries)(baseName(rest)));
  };

const sourceEntry = (kind: Kind, inner: string): boolean => {
  const layered = pipe(
    Option.fromNullishOr(kind.layers),
    Option.flatMap((layers) => Option.map(below(layers.dir)(inner), layeredEntry(layers))),
  );
  const tree = pipe(
    Option.fromNullishOr(kind.tree),
    Option.flatMap((found) => Option.map(below(found.dir)(inner), treeEntry(found))),
  );
  return layered.pipe(
    Option.orElse(() => tree),
    Option.getOrElse(() => false),
  );
};

export const isPublicEntry =
  (kind: Kind) =>
  (inner: string): boolean =>
    COMMAND.test(inner) || sourceEntry(kind, inner);
