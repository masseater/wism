import { ancestors, baseName, below, parent } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import type { Kind, Language, Tree } from "#/kind/index.ts";
import { memoize } from "#/memo.ts";

/** @hime5 wism.layout.instance */
export interface Instance {
  readonly kind: Kind;
  readonly dir: string;
}

/** @hime5 wism.layout.owned-tree */
export interface OwnedTree {
  readonly dir: string;
  readonly tree: Tree;
}

/** @hime5 wism.layout.layout */
export interface Layout {
  readonly files: readonly string[];
  readonly owners: (file: string) => readonly Instance[];
  readonly trees: (file: string) => readonly OwnedTree[];
  readonly treesIn: Readonly<Record<Language, (file: string) => readonly OwnedTree[]>>;
}

/** @hime5 wism.layout.root-path */
const ROOT_PATH = ".";

const dirPath = (dir: string): string =>
  pipe(
    Option.some(dir),
    Option.filter(Str.isNonEmpty),
    Option.getOrElse(() => ROOT_PATH),
  );

const dirsWith =
  (files: readonly string[]) =>
  (marker: string): readonly string[] =>
    pipe(
      files,
      Arr.filter((file) => baseName(file) === marker),
      Arr.map(parent),
    );

const instancesOf =
  (files: readonly string[]) =>
  (kind: Kind): readonly Instance[] => {
    const isWanted = Option.match(Option.fromNullishOr(kind.paths), {
      onNone: () => (): boolean => true,
      onSome: matcher,
    });
    return pipe(
      dirsWith(files)(kind.marker),
      Arr.filter((dir) => isWanted(dirPath(dir))),
      Arr.map((dir) => ({ kind, dir })),
    );
  };

const treesOf = ({ kind, dir }: Instance): readonly OwnedTree[] =>
  pipe(
    Option.fromNullishOr(kind.tree),
    Option.map((tree) => ({ dir, tree })),
    Option.toArray,
  );

const nearest = <Value extends Pick<Instance, "dir">>(
  values: readonly Value[],
): ((file: string) => readonly Value[]) => {
  const byDir = Arr.groupBy(values, ({ dir }) => dir);
  return memoize((file) =>
    pipe(
      ancestors(file),
      Arr.findFirst((dir) => Rec.get(byDir, dir)),
      Option.getOrElse((): readonly Value[] => []),
    ),
  );
};

export const withinTree =
  ({ dir, tree }: OwnedTree) =>
  (path: string): Option.Option<string> =>
    pipe(below(dir)(path), Option.flatMap(below(tree.dir)));

export const makeLayout =
  (kinds: readonly Kind[]) =>
  (files: readonly string[]): Layout => {
    const instances = pipe(kinds, Arr.flatMap(instancesOf(files)));
    const trees = pipe(instances, Arr.flatMap(treesOf));
    const treesIn = (language: Language): Layout["trees"] =>
      nearest(
        pipe(
          trees,
          Arr.filter(({ tree }) => tree.language === language),
        ),
      );
    return {
      files,
      owners: nearest(instances),
      trees: nearest(trees),
      treesIn: { typescript: treesIn("typescript"), rust: treesIn("rust") },
    };
  };

export const idlePaths =
  (kinds: readonly Kind[]) =>
  (files: readonly string[]): readonly string[] =>
    pipe(
      kinds,
      Arr.flatMap(({ name, marker, paths }) => {
        const dirs = pipe(dirsWith(files)(marker), Arr.map(dirPath));
        return pipe(
          paths ?? [],
          Arr.filter((path) => !pipe(dirs, Arr.some(matcher([path])))),
          Arr.map(
            (path) =>
              `paths "${path}" of the kind ${name} matches no directory that holds ${marker}`,
          ),
        );
      }),
      Arr.dedupe,
    );
