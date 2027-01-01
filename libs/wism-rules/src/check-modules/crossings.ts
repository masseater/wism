import { below, hasExtension, joinAll } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import type { Edge, Graph } from "#/graph.ts";
import { SOURCE_EXTENSIONS, isIndexFile, modulePathOf } from "#/kind/index.ts";
import type { Language, ModulePath } from "#/kind/index.ts";
import type { Layout, ModuleTree } from "#/layout/index.ts";

/** @hime5 wism-rules.crossings.ends */
interface Ends {
  readonly crate: string;
  readonly from: Option.Option<ModulePath>;
  readonly to: ModulePath;
  readonly nameOf: (path: ModulePath) => string;
  readonly wildcardIn: Option.Option<string>;
}

/** @hime5 wism-rules.crossings.reached */
interface Reached {
  readonly language: Language;
  readonly file: string;
  readonly endsIn: (tree: ModuleTree) => Option.Option<Ends>;
}

/** @hime5 wism-rules.crossings.crossing */
export interface Crossing {
  readonly edge: Edge;
  readonly scope: string;
  readonly directory: string;
  readonly source: Option.Option<string>;
  readonly entered: ModulePath;
  readonly module: string;
  readonly wildcardIn: Option.Option<string>;
}

type ModuleTarget = Extract<Edge["target"], { readonly type: "module" }>;

const isScript = hasExtension(SOURCE_EXTENSIONS.typescript);

const directoryAt = (root: string, path: ModulePath): string =>
  joinAll(Arr.filter([root, ...path], Str.isNonEmpty));

const isWildcard = ({ names }: Edge): boolean =>
  pipe(
    names,
    Arr.some(({ name, as }) => name === "*" && Predicate.isNotUndefined(as)),
  );

const scriptEnds =
  (edge: Edge, file: string): Reached["endsIn"] =>
  ({ root }) => {
    const from = below(root)(edge.from);
    return pipe(
      below(root)(file),
      Option.filter(isScript),
      Option.map((inner) => ({
        crate: "",
        from: pipe(from, Option.map(modulePathOf)),
        to: modulePathOf(inner),
        nameOf: (path) => directoryAt(root, path),
        wildcardIn: pipe(
          from,
          Option.filter((path) => isWildcard(edge) && isIndexFile(path)),
          Option.as("entry file"),
        ),
      })),
    );
  };

const rustEnds =
  (edge: Edge, file: string, { crate, from, module }: ModuleTarget): Reached["endsIn"] =>
  ({ root }) => {
    const isChecked = (path: string): boolean =>
      pipe(
        below(root)(path),
        Option.exists((inner) => !Str.startsWith("bin/")(inner)),
      );
    return Option.liftPredicate(
      {
        crate,
        from: Option.some(from),
        to: module,
        nameOf: (path: ModulePath) => `crate::${Arr.join(path, "::")}`,
        wildcardIn: pipe(
          Option.some("module"),
          Option.filter(() => isWildcard(edge)),
        ),
      },
      () => isChecked(edge.from) && isChecked(file),
    );
  };

const reachedBy = (edge: Edge): Option.Option<Reached> => {
  const { target } = edge;
  if (target.type === "file") {
    const { value: file } = target;
    return Option.some({ language: "typescript", file, endsIn: scriptEnds(edge, file) });
  }
  return pipe(
    Option.fromUndefinedOr(target.file),
    Option.map((file) => ({ language: "rust", file, endsIn: rustEnds(edge, file, target) })),
  );
};

const sharedPath = (left: ModulePath, right: ModulePath): ModulePath =>
  pipe(
    Arr.zip(left, right),
    Arr.takeWhile(([one, other]) => one === other),
    Arr.map(([name]) => name),
  );

const crossingIn =
  (edge: Edge, { language, root }: ModuleTree) =>
  ({ crate, from, to, nameOf, wildcardIn }: Ends): Crossing => {
    const shared = sharedPath(
      Option.getOrElse(from, () => []),
      to,
    );
    const entered = Arr.drop(to, shared.length);
    const directory = directoryAt(root, shared);
    return {
      edge,
      scope: Arr.join([language, root, directory, crate], " "),
      directory,
      source: pipe(from, Option.flatMap(Arr.get(shared.length))),
      entered,
      module: nameOf([...shared, ...Option.toArray(Arr.head(entered))]),
      wildcardIn,
    };
  };

export const crossingsOf =
  (edges: Graph["edges"]) =>
  (layout: Layout): readonly Crossing[] => {
    const linted = new Set(layout.files);
    return pipe(
      edges,
      Arr.flatMap((edge) =>
        pipe(
          reachedBy(edge),
          Option.filter(({ file }) => linted.has(file)),
          Option.map(({ language, file, endsIn }) => {
            const treesOf = layout.treesIn[language];
            return pipe(
              treesOf(edge.from),
              Arr.filter((tree) => Arr.contains(treesOf(file), tree)),
              Arr.flatMap((tree) =>
                pipe(endsIn(tree), Option.map(crossingIn(edge, tree)), Option.toArray),
              ),
            );
          }),
          Option.getOrElse(() => []),
        ),
      ),
    );
  };
