import { ancestors, baseName, join, parent, withoutPrefix } from "@r_masseater/quinvaro";
import { matcher, selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Record as Rec, Result, String as Str, pipe } from "effect";

import { MARKERS } from "#/kind/index.ts";
import type { Kind, Language, Placement } from "#/kind/index.ts";

/** @hime5 wism-rules.layout.placement-check */
interface PlacementCheck {
  readonly covers: (inner: string) => boolean;
  readonly allows: (inner: string) => boolean;
  readonly message: string;
}

/** @hime5 wism-rules.layout.kind-directory */
interface KindDirectory {
  readonly dir: string;
  readonly placements: readonly PlacementCheck[];
}

/** @hime5 wism-rules.layout.module-tree */
export interface ModuleTree {
  readonly dir: string;
  readonly language: Language;
  readonly root: string;
}

/** @hime5 wism-rules.layout.layout */
export interface Layout {
  readonly files: readonly string[];
  readonly kindDirectoriesOf: (file: string) => readonly KindDirectory[];
  readonly treesOf: (file: string) => readonly ModuleTree[];
  readonly treesIn: Readonly<Record<Language, (file: string) => readonly ModuleTree[]>>;
}

/** @hime5 wism-rules.layout.marked-kind */
interface MarkedKind {
  readonly kind: Kind;
  readonly marked: readonly string[];
}

const pathOf = (dir: string): string =>
  pipe(
    Option.some(dir),
    Option.filter(Str.isNonEmpty),
    Option.getOrElse(() => "."),
  );

const markedIn =
  (files: readonly string[]) =>
  (kind: Kind): MarkedKind => ({
    kind,
    marked: pipe(
      files,
      Arr.filter((file) => baseName(file) === kind.marker),
      Arr.map(parent),
    ),
  });

const unmatchedPaths = ({ kind, marked }: MarkedKind): readonly string[] =>
  pipe(
    kind.paths ?? [],
    Arr.filter((glob) => {
      const matches = matcher([withoutPrefix("!")(glob)]);
      return !pipe(
        marked,
        Arr.some((dir) => matches(pathOf(dir))),
      );
    }),
    Arr.map(
      (glob) =>
        `paths "${glob}" of the kind ${kind.name} matches no directory that holds ${kind.marker}`,
    ),
  );

const chosenDirs = ({ kind, marked }: MarkedKind): readonly string[] =>
  Option.match(Option.fromUndefinedOr(kind.paths), {
    onNone: () => marked,
    onSome: (paths) => {
      const isChosen = selects(paths);
      return pipe(
        marked,
        Arr.filter((dir) => isChosen(pathOf(dir))),
      );
    },
  });

const placementCheck =
  (kind: string) =>
  ({ files, allow, message }: Placement): PlacementCheck => ({
    covers: selects(files),
    allows: selects(allow),
    message: message ?? `sits where the kind "${kind}" does not allow it.`,
  });

const kindDirectories = (marked: MarkedKind): readonly KindDirectory[] => {
  const { name, placements = [] } = marked.kind;
  const checks = pipe(placements, Arr.map(placementCheck(name)));
  return pipe(
    chosenDirs(marked),
    Arr.map((dir) => ({ dir, placements: checks })),
  );
};

const moduleTrees = (marked: MarkedKind): readonly ModuleTree[] =>
  pipe(
    Option.fromUndefinedOr(marked.kind.tree),
    Option.map(({ language, dir: inner }) =>
      pipe(
        chosenDirs(marked),
        Arr.map((dir) => ({ dir, language, root: join(dir)(inner) })),
      ),
    ),
    Option.getOrElse(() => []),
  );

const nearest = <Value extends Pick<KindDirectory, "dir">>(
  values: readonly Value[],
): ((file: string) => readonly Value[]) => {
  const byDir = Arr.groupBy(values, ({ dir }) => dir);
  const found = new Map<string, readonly Value[]>();
  const search = (file: string): readonly Value[] =>
    pipe(
      ancestors(file),
      Arr.findFirst((dir) => Rec.get(byDir, dir)),
      Option.getOrElse(() => []),
    );
  return (file) => found.getOrInsertComputed(file, search);
};

export const makeLayout =
  (kinds: readonly Kind[]) =>
  (files: readonly string[]): Result.Result<Layout, string> => {
    const marked = pipe(kinds, Arr.map(markedIn(files)));
    return Arr.match(pipe(marked, Arr.flatMap(unmatchedPaths), Arr.dedupe), {
      onEmpty: () => {
        const directories = pipe(marked, Arr.flatMap(kindDirectories));
        const trees = pipe(marked, Arr.flatMap(moduleTrees));
        return Result.succeed({
          files,
          kindDirectoriesOf: nearest(directories),
          treesOf: nearest(trees),
          treesIn: pipe(
            MARKERS,
            Rec.map((_marker, language) =>
              nearest(
                pipe(
                  trees,
                  Arr.filter((tree) => tree.language === language),
                ),
              ),
            ),
          ),
        });
      },
      onNonEmpty: (unmatched) => Result.fail(Arr.join(unmatched, "\n")),
    });
  };
