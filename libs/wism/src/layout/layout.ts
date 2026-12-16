import { matcher } from "@r_masseater/quinvaro/glob";
import { ancestors, baseName, below, parent } from "@r_masseater/quinvaro/path";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import type { Kind } from "#/kind/index.ts";
import { memoize } from "#/memo.ts";

/** @hime5 wism.layout.instance */
export interface Instance {
  readonly kind: Kind;
  readonly dir: string;
}

/** @hime5 wism.layout.layout */
export interface Layout {
  readonly files: readonly string[];
  readonly instances: readonly Instance[];
  readonly exists: (path: string) => boolean;
  readonly owners: (file: string) => readonly Instance[];
  readonly inner: (instance: Instance) => (path: string) => Option.Option<string>;
}

/** @hime5 wism.layout.root-path */
const ROOT_PATH = ".";

const dirPath = (dir: string): string =>
  pipe(
    Option.some(dir),
    Option.filter(Str.isNonEmpty),
    Option.getOrElse(() => ROOT_PATH),
  );

const markerDir =
  (marker: string) =>
  (file: string): Option.Option<string> =>
    pipe(
      Option.some(file),
      Option.filter((path) => baseName(path) === marker),
      Option.map((path) => parent(path)),
    );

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

/** @hime5 wism.layout.index */
interface Index {
  readonly instances: readonly Instance[];
  readonly byDir: Readonly<Record<string, readonly Instance[]>>;
  readonly isPath: (path: string) => boolean;
}

const pathsOf = (files: readonly string[]): ((path: string) => boolean) => {
  const paths = new Set([...files, ...pipe(files, Arr.flatMap(ancestors))]);
  return (path) => paths.has(path);
};

const indexOf = (kinds: readonly Kind[], files: readonly string[]): Index => {
  const instances = pipe(kinds, Arr.flatMap(instancesOf(files)));
  return {
    instances,
    byDir: Arr.groupBy(instances, ({ dir }) => dir),
    isPath: pathsOf(files),
  };
};

const ownersIn =
  ({ byDir }: Readonly<Index>) =>
  (file: string): readonly Instance[] =>
    pipe(
      ancestors(file),
      Arr.findFirst((dir) => Rec.get(byDir, dir)),
      Option.getOrElse((): readonly Instance[] => []),
    );

const inner =
  (instance: Instance) =>
  (path: string): Option.Option<string> =>
    below(instance.dir)(path);

export const makeLayout =
  (kinds: readonly Kind[]) =>
  (files: readonly string[]): Layout => {
    const index = indexOf(kinds, files);
    const owners = memoize(ownersIn(index));
    return {
      files,
      instances: index.instances,
      exists: (path) => Str.isEmpty(path) || index.isPath(path),
      owners,
      inner,
    };
  };
