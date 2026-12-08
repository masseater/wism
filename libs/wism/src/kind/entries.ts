import { baseName, below, matcher, segments } from "@r_masseater/path-kit";
import { Option, pipe } from "effect";

import type { Kind, Tree } from "./types.ts";

/** @hime5 wism.kind-entries.command */
const COMMAND = /^bin\/[^/]+$/u;

/** @hime5 wism.kind-entries.one */
const ONE = 1;

/** @hime5 wism.kind-entries.two */
const TWO = 2;

const treeEntry =
  (tree: Tree) =>
  (rest: string): boolean => {
    const parts = segments(rest);
    return parts.length === ONE || (parts.length === TWO && matcher(tree.entries)(baseName(rest)));
  };

const sourceEntry = (kind: Kind, inner: string): boolean =>
  pipe(
    Option.fromNullishOr(kind.tree),
    Option.flatMap((found) => Option.map(below(found.dir)(inner), treeEntry(found))),
    Option.getOrElse(() => false),
  );

export const isPublicEntry =
  (kind: Kind) =>
  (inner: string): boolean =>
    COMMAND.test(inner) || sourceEntry(kind, inner);
