import { ancestors, baseName, below, join, matcher, parent } from "@r_masseater/path-kit";
import type { Matcher } from "@r_masseater/path-kit";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import type { Kind, Layers } from "#/kind/index.ts";
import { memoize } from "#/memo.ts";

import { IGNORED, OUTSIDE, globsOf, locateRest } from "./position.ts";
import type { LayerGlobs, Position } from "./position.ts";

/** One directory of a given kind, such as one workspace. */
export interface Instance {
  readonly kind: Kind;
  readonly dir: string;
}

/** Where a file sits within one directory of a kind. */
export interface Located {
  readonly instance: Instance;
  readonly position: Position;
}

/** Answers where each file sits in the repository's directories and layers. */
export interface Layout {
  readonly files: readonly string[];
  readonly instances: readonly Instance[];
  readonly exists: (path: string) => boolean;
  readonly owners: (file: string) => readonly Instance[];
  readonly inner: (instance: Instance) => (path: string) => Option.Option<string>;
  readonly isEntry: (instance: Instance) => (inner: string) => boolean;
  readonly isOpen: (instance: Instance) => (rest: string) => boolean;
  readonly locate: (instance: Instance) => (path: string) => Position;
  readonly located: (path: string) => readonly Located[];
}

/**
 * Path of the repository root.
 * @hime5 wism.layout.root-path
 */
const ROOT_PATH = ".";

/** Writes a directory path, using the root path for the repository root. */
const dirPath = (dir: string): string =>
  pipe(
    Option.some(dir),
    Option.filter(Str.isNonEmpty),
    Option.getOrElse(() => ROOT_PATH),
  );

/** Finds the directory a marker file marks. */
const markerDir =
  (marker: string) =>
  (file: string): Option.Option<string> =>
    pipe(
      Option.some(file),
      Option.filter((path) => baseName(path) === marker),
      Option.map((path) => parent(path)),
    );

/** Finds every directory of a kind, by its marker file and paths. */
const instancesOf =
  (files: readonly string[]) =>
  (kind: Kind): readonly Instance[] => {
    const wanted = Option.map(Option.fromNullishOr(kind.paths), matcher);
    const allowed = (dir: string): boolean =>
      Option.match(wanted, { onNone: () => true, onSome: (paths) => paths(dirPath(dir)) });
    const instanceAt = (file: string): Option.Option<Instance> =>
      pipe(
        markerDir(kind.marker)(file),
        Option.filter(allowed),
        Option.map((dir) => ({ kind, dir })),
      );
    return pipe(files, Arr.map(instanceAt), Arr.getSomes);
  };

/** Lookups built once for a set of files: directories by kind, globs and entry directories. */
interface Index {
  readonly instances: readonly Instance[];
  readonly byDir: Readonly<Record<string, readonly Instance[]>>;
  readonly globsFor: (kind: Kind) => Option.Option<LayerGlobs>;
  readonly isEntryDir: (dir: string) => boolean;
  readonly isPath: (path: string) => boolean;
}

/** Compiles the layer globs of every kind once. */
const globsByKind = (kinds: readonly Kind[]): ((kind: Kind) => Option.Option<LayerGlobs>) => {
  const globs = new Map(
    pipe(
      kinds,
      Arr.map((kind) =>
        Option.map(Option.fromNullishOr(kind.layers), (layers) => [kind, globsOf(layers)] as const),
      ),
      Arr.getSomes,
    ),
  );
  return (kind) => Option.fromNullishOr(globs.get(kind));
};

/** Finds the directories that hold an entry file, which are slices. */
const entryDirsOf = (
  kinds: readonly Kind[],
  files: readonly string[],
): ((dir: string) => boolean) => {
  const entries = pipe(
    kinds,
    Arr.map((kind) => Option.fromNullishOr(kind.layers)),
    Arr.getSomes,
    Arr.map((layers) => globsOf(layers).entries),
  );
  const isEntryFile = (file: string): boolean =>
    pipe(
      entries,
      Arr.some((entry) => entry(baseName(file))),
    );
  const dirs = new Set(
    pipe(
      files,
      Arr.filter(isEntryFile),
      Arr.map((file) => parent(file)),
    ),
  );
  return (dir) => dirs.has(dir);
};

/** Tells whether a path is a tracked file or one of its directories. */
const pathsOf = (files: readonly string[]): ((path: string) => boolean) => {
  const paths = new Set([...files, ...pipe(files, Arr.flatMap(ancestors))]);
  return (path) => paths.has(path);
};

/** Builds the lookups for a set of files. */
const indexOf = (kinds: readonly Kind[], files: readonly string[]): Index => {
  const instances = pipe(kinds, Arr.flatMap(instancesOf(files)));
  return {
    instances,
    byDir: Arr.groupBy(instances, ({ dir }) => dir),
    globsFor: globsByKind(kinds),
    isEntryDir: entryDirsOf(kinds, files),
    isPath: pathsOf(files),
  };
};

/** Finds the nearest directories of a kind that contain a file. */
const ownersIn =
  ({ byDir }: Readonly<Index>) =>
  (file: string): readonly Instance[] =>
    pipe(
      ancestors(file),
      Arr.findFirst((dir) => Rec.get(byDir, dir)),
      Option.getOrElse((): readonly Instance[] => []),
    );

/** Reads a path relative to a directory of a kind. */
const inner =
  (instance: Instance) =>
  (path: string): Option.Option<string> =>
    below(instance.dir)(path);

/** Builds the function that places a path within a directory's layers. */
const scopeOf =
  ({ isEntryDir }: Readonly<Index>, instance: Instance) =>
  (layers: Layers, globs: LayerGlobs): ((rest: string) => Position) => {
    const base = join(instance.dir)(layers.dir);
    return locateRest({ layers, globs, isSlice: (sub) => isEntryDir(join(base)(sub)) });
  };

/** Places a path within a directory of a kind. */
const locateIn =
  (index: Readonly<Index>) =>
  (instance: Instance) =>
  (path: string): Position => {
    const layerGlobs = index.globsFor(instance.kind);
    const layers = Option.fromNullishOr(instance.kind.layers);
    const within = inner(instance)(path);
    return pipe(
      Option.all({ layers, layerGlobs, within }),
      Option.filter((found) => found.layerGlobs.files(found.within)),
      Option.map((found) =>
        Option.match(below(found.layers.dir)(found.within), {
          onNone: () => OUTSIDE,
          onSome: scopeOf(index, instance)(found.layers, found.layerGlobs),
        }),
      ),
      Option.getOrElse(() => IGNORED),
    );
  };

/** Tells whether a path matches one of the layer globs of a kind. */
const globMatches =
  ({ globsFor }: Readonly<Index>, pick: (layerGlobs: LayerGlobs) => Matcher) =>
  (instance: Instance) =>
  (path: string): boolean =>
    pipe(
      globsFor(instance.kind),
      Option.exists((layerGlobs) => pick(layerGlobs)(path)),
    );

/** Remembers where paths sit for each directory of a kind. */
const perInstance = (
  locate: (instance: Instance) => (path: string) => Position,
): ((instance: Instance) => (path: string) => Position) => {
  const cache = new WeakMap<Instance, (path: string) => Position>();
  const store = (instance: Instance): ((path: string) => Position) => {
    const located = memoize(locate(instance));
    cache.set(instance, located);
    return located;
  };
  return (instance) =>
    Option.getOrElse(Option.fromNullishOr(cache.get(instance)), () => store(instance));
};

/** Builds the layout that places the repository's files in their directories and layers. */
export const makeLayout =
  (kinds: readonly Kind[]) =>
  (files: readonly string[]): Layout => {
    const index = indexOf(kinds, files);
    const owners = memoize(ownersIn(index));
    const locate = perInstance(locateIn(index));
    return {
      files,
      instances: index.instances,
      exists: (path) => Str.isEmpty(path) || index.isPath(path),
      owners,
      inner,
      isEntry: globMatches(index, ({ entries }) => entries),
      isOpen: globMatches(index, ({ open }) => open),
      locate,
      located: memoize((path) =>
        pipe(
          owners(path),
          Arr.map((instance) => ({ instance, position: locate(instance)(path) })),
        ),
      ),
    };
  };
