import { below, join, matcher, segments } from "@r_masseater/path-kit";
import type { Matcher } from "@r_masseater/path-kit";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import { atFile } from "#/finding.ts";
import type { Finding } from "#/finding.ts";
import type { Kind } from "#/kind/index.ts";
import { asLayer } from "#/layout/index.ts";
import type { Instance, Layout, Located } from "#/layout/index.ts";

/**
 * Rule that each file sits where its kind of directory allows.
 * @hime5 wism.placement.placement
 */
export const PLACEMENT = "placement";

/**
 * Rule that no module sits directly in the layers directory.
 * @hime5 wism.placement.loose-file
 */
export const LOOSE_FILE = "loose-file";

/**
 * Rule that each directory under the layers directory is a layer.
 * @hime5 wism.placement.layer-name
 */
export const LAYER_NAME = "layer-name";

/**
 * Rule that a directory of a crowded layer holds no more files than the limit.
 * @hime5 wism.placement.crowded-slice
 */
export const CROWDED_SLICE = "crowded-slice";

/**
 * Rule that a module tree has no directory named after a layer.
 * @hime5 wism.placement.layered-tree
 */
export const LAYERED_TREE = "layered-tree";

/**
 * A path of one part sits directly in its directory.
 * @hime5 wism.placement.one-part
 */
const ONE_PART = 1;

/**
 * Asks to move the modules of a layer-named directory up into directories named after what they do.
 * @hime5 wism.placement.layered-tree-message
 */
const LAYERED_TREE_MESSAGE =
  "is a layer, and a module tree has no layers. Move each module in it up to its own directory, named after what it does.";

/** A placement rule with its globs turned into matchers. */
interface Compiled {
  readonly files: Matcher;
  readonly allow: Matcher;
  readonly message: string;
}

/** Turns the placement rules of a kind into matchers, with a default message. */
const compile = (kind: Kind): readonly Compiled[] =>
  pipe(
    kind.placements ?? [],
    Arr.map((placement) => ({
      files: matcher(placement.files),
      allow: matcher(placement.allow),
      message: placement.message ?? `is not a place a ${kind.name} allows for this file.`,
    })),
  );

/** Finds the directory that holds the layers of a kind. */
const layersDir = (kind: Kind): string =>
  pipe(
    Option.fromNullishOr(kind.layers),
    Option.map(({ dir }) => dir),
    Option.getOrElse(() => ""),
  );

/** Explains which layer names a kind allows. */
const layerMessage = (kind: Kind): string =>
  pipe(
    Option.fromNullishOr(kind.layers),
    Option.map(({ order }) => Arr.join(order, ", ")),
    Option.getOrElse(() => ""),
    (names) => `is not a layer. Use one of ${names}.`,
  );

/** Explains that a file must sit in a layer, not directly in the layers directory. */
const looseMessage = (kind: Kind): string =>
  `sits directly in ${layersDir(kind)}/. Put it in a layer.`;

/** Reports a file that sits where its kind does not allow. */
const placementFindings =
  (compiled: (kind: Kind) => readonly Compiled[], path: string) =>
  (within: string, kind: Kind): readonly Finding[] =>
    pipe(
      compiled(kind),
      Arr.filter((placement) => placement.files(within) && !placement.allow(within)),
      Arr.map(({ message }) => atFile({ path, rule: PLACEMENT, message })),
    );

/** Reports a file that sits loose or in a directory that is not a layer. */
const positionFindings = (path: string, { instance, position }: Located): readonly Finding[] => {
  const { kind } = instance;
  if (position.type === "loose") {
    return [atFile({ path, rule: LOOSE_FILE, message: looseMessage(kind) })];
  }
  if (position.type !== "unknownLayer") {
    return [];
  }
  const base = join(instance.dir)(join(layersDir(kind))(position.layer));
  const reported = Option.match(below(base)(path), { onNone: () => path, onSome: () => base });
  return [atFile({ path: reported, rule: LAYER_NAME, message: layerMessage(kind) })];
};

/** Reports a module tree directory named after a layer. */
const treeFindings = ({ instance }: Located, within: string): readonly Finding[] =>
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

/** Reports every placement problem of one file. */
const findingsAt =
  (layout: Layout, compiled: (kind: Kind) => readonly Compiled[]) =>
  (path: string): readonly Finding[] =>
    pipe(
      layout.located(path),
      Arr.flatMap((located) => {
        const own = (within: string): readonly Finding[] => [
          ...placementFindings(compiled, path)(within, located.instance.kind),
          ...positionFindings(path, located),
          ...treeFindings(located, within),
        ];
        return Option.match(layout.inner(located.instance)(path), {
          onNone: (): readonly Finding[] => [],
          onSome: own,
        });
      }),
    );

/** Identifies a finding by everything it reports, to drop repeats. */
const keyOf = ({ path, rule, message }: Finding): string => `${path}\0${rule}\0${message}`;

/** Reports directories of crowded layers that hold too many files. */
const crowdedAt =
  (layout: Layout) =>
  (instance: Instance): readonly Finding[] =>
    pipe(
      Option.fromNullishOr(instance.kind.layers),
      Option.flatMap((layers) =>
        Option.map(Option.fromNullishOr(layers.crowded), (crowded) => ({ layers, crowded })),
      ),
      Option.map(({ layers, crowded }) => {
        const ignored = matcher(crowded.ignored);
        const counted = pipe(
          layout.files,
          Arr.filter((file) => !ignored(file)),
          Arr.flatMap((file) =>
            pipe(
              asLayer(layout.locate(instance)(file)),
              Option.filter(({ layer }) => Arr.contains(crowded.layers, layer)),
              Option.map(({ layer, slice }) =>
                slice.pipe(
                  Option.match({ onNone: () => layer, onSome: join(layer) }),
                  join(join(instance.dir)(layers.dir)),
                ),
              ),
              Option.toArray,
            ),
          ),
        );
        return pipe(
          Arr.groupBy(counted, (dir) => dir),
          Rec.toEntries,
          Arr.filter(([, members]) => members.length > crowded.most),
          Arr.map(([dir, members]) =>
            atFile({
              path: dir,
              rule: CROWDED_SLICE,
              message: `holds ${String(members.length)} modules, more than ${String(crowded.most)}. Split it into slices of features, one for each thing the code does.`,
            }),
          ),
        );
      }),
      Option.getOrElse((): readonly Finding[] => []),
    );

/** Checks that every file of the repository sits where its layout allows. */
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
  return [...new Map(keyed).values(), ...pipe(layout.instances, Arr.flatMap(crowdedAt(layout)))];
};
