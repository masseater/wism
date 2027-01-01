import { below, join, segments } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import { atFile } from "#/finding.ts";
import type { Finding } from "#/finding.ts";
import { CONFIG_FILES, SOURCES } from "#/kind/index.ts";
import type { Kind } from "#/kind/index.ts";
import { withinTree } from "#/layout/index.ts";
import type { Layout } from "#/layout/index.ts";

type Matcher = ReturnType<typeof matcher>;

/** @hime5 wism.placement.placement */
export const PLACEMENT = "placement";

/** @hime5 wism.placement.layered-tree */
export const LAYERED_TREE = "layered-tree";

/** @hime5 wism.placement.outside-kinds */
export const OUTSIDE_KINDS = "outside-kinds";

/** @hime5 wism.placement.one-part */
const ONE_PART = 1;

/** @hime5 wism.placement.layered-tree-message */
const LAYERED_TREE_MESSAGE =
  "is a layer, and a module tree has no layers. Move each module in it up to its own directory, named after what it does.";

/** @hime5 wism.placement.outside-kinds-message */
const OUTSIDE_KINDS_MESSAGE =
  "belongs to no kind, so nothing checks where it sits or what it imports. Move it into a directory that a kind covers, or add a kind for its directory.";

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

/** @hime5 wism.placement.compiled-kinds */
const COMPILED = new WeakMap<Kind, readonly Compiled[]>();

/** @hime5 wism.placement.placed */
interface Placed {
  readonly placement: Compiled;
  readonly within: string;
}

const placedAt =
  (layout: Layout) =>
  (path: string): readonly Placed[] =>
    pipe(
      layout.owners(path),
      Arr.flatMap(({ kind, dir }) =>
        pipe(
          Option.toArray(below(dir)(path)),
          Arr.flatMap((within) =>
            pipe(
              COMPILED.getOrInsertComputed(kind, compile),
              Arr.filter(({ files }) => files(within)),
              Arr.map((placement) => ({ placement, within })),
            ),
          ),
        ),
      ),
    );

const misplaced =
  (path: string) =>
  (placed: readonly Placed[]): readonly Finding[] =>
    pipe(
      placed,
      Arr.filter(({ placement, within }) => !placement.allow(within)),
      Arr.map(({ placement: { message } }) => atFile({ file: path, rule: PLACEMENT, message })),
    );

const layersAt =
  (layout: Layout) =>
  (path: string): readonly Finding[] =>
    pipe(
      layout.trees(path),
      Arr.flatMap((owned) =>
        pipe(
          withinTree(owned)(path),
          Option.map(segments),
          Option.filter((parts) => parts.length > ONE_PART),
          Option.flatMap(Arr.head),
          Option.filter((first) => Arr.contains(owned.tree.layerNames, first)),
          Option.map((first) => join(join(owned.dir)(owned.tree.dir))(first)),
          Option.toArray,
        ),
      ),
      Arr.map((dir) => atFile({ file: dir, rule: LAYERED_TREE, message: LAYERED_TREE_MESSAGE })),
    );

/** @hime5 wism.placement.languages */
const LANGUAGES = pipe(SOURCES, Rec.map(matcher), Rec.toEntries);

const isRootConfig = matcher([CONFIG_FILES]);

const isOutside =
  (layout: Layout) =>
  (path: string): boolean =>
    !isRootConfig(path) &&
    pipe(
      LANGUAGES,
      Arr.some(
        ([language, isSource]) =>
          isSource(path) && Arr.isReadonlyArrayEmpty(layout.treesIn[language](path)),
      ),
    );

const outside =
  (layout: Layout) =>
  (path: string): readonly Finding[] =>
    pipe(
      Option.liftPredicate(path, isOutside(layout)),
      Option.map(() => atFile({ file: path, rule: OUTSIDE_KINDS, message: OUTSIDE_KINDS_MESSAGE })),
      Option.toArray,
    );

const findingsAt =
  (layout: Layout) =>
  (path: string): readonly Finding[] => [
    ...Arr.match(placedAt(layout)(path), {
      onEmpty: () => outside(layout)(path),
      onNonEmpty: misplaced(path),
    }),
    ...layersAt(layout)(path),
  ];

const keyOf = ({ file, rule, message }: Finding): string => `${file}\0${rule}\0${message}`;

export const checkPlacement = (layout: Layout): readonly Finding[] => {
  const keyed = pipe(
    layout.files,
    Arr.flatMap(findingsAt(layout)),
    Arr.map((item) => [keyOf(item), item] as const),
  );
  return [...new Map(keyed).values()];
};
