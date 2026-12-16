import { matcher } from "@r_masseater/quinvaro/glob";
import type { Matcher } from "@r_masseater/quinvaro/glob";
import { below, join, segments } from "@r_masseater/quinvaro/path";
import { Array as Arr, Option, pipe } from "effect";

import { atFile } from "#/finding.ts";
import type { Finding } from "#/finding.ts";
import type { Kind } from "#/kind/index.ts";
import type { Instance, Layout } from "#/layout/index.ts";

/** @hime5 wism.placement.placement */
export const PLACEMENT = "placement";

/** @hime5 wism.placement.layered-tree */
export const LAYERED_TREE = "layered-tree";

/** @hime5 wism.placement.one-part */
const ONE_PART = 1;

/** @hime5 wism.placement.layered-tree-message */
const LAYERED_TREE_MESSAGE =
  "is a layer, and a module tree has no layers. Move each module in it up to its own directory, named after what it does.";

/** @hime5 wism.placement.compiled */
interface Compiled {
  readonly files: Matcher;
  readonly allow: Matcher;
  readonly message: string;
}

const compile = (kind: Kind): readonly Compiled[] =>
  pipe(
    kind.placements ?? [],
    Arr.map((placement) => ({
      files: matcher(placement.files),
      allow: matcher(placement.allow),
      message: placement.message ?? `is not a place a ${kind.name} allows for this file.`,
    })),
  );

const placementFindings =
  (compiled: (kind: Kind) => readonly Compiled[], path: string) =>
  (within: string, kind: Kind): readonly Finding[] =>
    pipe(
      compiled(kind),
      Arr.filter((placement) => placement.files(within) && !placement.allow(within)),
      Arr.map(({ message }) => atFile({ path, rule: PLACEMENT, message })),
    );

const treeFindings = (instance: Instance, within: string): readonly Finding[] =>
  pipe(
    Option.fromNullishOr(instance.kind.tree),
    Option.flatMap((tree) =>
      pipe(
        below(tree.dir)(within),
        Option.map(segments),
        Option.filter((parts) => parts.length > ONE_PART),
        Option.flatMap(Arr.head),
        Option.filter((first) => Arr.contains(tree.layerNames, first)),
        Option.map((first) => join(join(instance.dir)(tree.dir))(first)),
      ),
    ),
    Option.match({
      onNone: (): readonly Finding[] => [],
      onSome: (dir) => [atFile({ path: dir, rule: LAYERED_TREE, message: LAYERED_TREE_MESSAGE })],
    }),
  );

const findingsAt =
  (layout: Layout, compiled: (kind: Kind) => readonly Compiled[]) =>
  (path: string): readonly Finding[] =>
    pipe(
      layout.owners(path),
      Arr.flatMap((instance) => {
        const own = (within: string): readonly Finding[] => [
          ...placementFindings(compiled, path)(within, instance.kind),
          ...treeFindings(instance, within),
        ];
        return Option.match(layout.inner(instance)(path), {
          onNone: (): readonly Finding[] => [],
          onSome: own,
        });
      }),
    );

const keyOf = ({ path, rule, message }: Finding): string => `${path}\0${rule}\0${message}`;

export const checkPlacement = (layout: Layout): readonly Finding[] => {
  const compiled = new Map(
    pipe(
      layout.instances,
      Arr.map(({ kind }) => [kind, compile(kind)] as const),
    ),
  );
  const lookup = (kind: Kind): readonly Compiled[] => compiled.get(kind) ?? [];
  const keyed = pipe(
    layout.files,
    Arr.flatMap(findingsAt(layout, lookup)),
    Arr.map((item) => [keyOf(item), item] as const),
  );
  return [...new Map(keyed).values()];
};
