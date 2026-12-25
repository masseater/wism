import { baseName, below, segments } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option } from "effect";

import type { Kind, Tree } from "./types.ts";

/** @hime5 wism.kind-entries.command */
const COMMAND = "bin";

/** @hime5 wism.kind-entries.one */
const ONE = 1;

/** @hime5 wism.kind-entries.two */
const TWO = 2;

const isCommandEntry = (inner: string): boolean => {
  const parts = segments(inner);
  return parts.length === TWO && Option.contains(Arr.head(parts), COMMAND);
};

const treeEntry = (tree: Tree): ((inner: string) => boolean) => {
  const isEntry = matcher(tree.entries);
  const isPublic = (rest: string): boolean => {
    const parts = segments(rest);
    return parts.length === ONE || (parts.length === TWO && isEntry(baseName(rest)));
  };
  return (inner) => Option.exists(below(tree.dir)(inner), isPublic);
};

export const isPublicEntry = (kind: Kind): ((inner: string) => boolean) => {
  const isInTree = Option.match(Option.fromNullishOr(kind.tree), {
    onNone: () => (): boolean => false,
    onSome: treeEntry,
  });
  return (inner) => isCommandEntry(inner) || isInTree(inner);
};
