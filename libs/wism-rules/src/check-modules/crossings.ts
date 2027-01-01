import { below, hasExtension, joinAll } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Edge, Graph } from "#/graph.ts";
import { SOURCE_EXTENSIONS, isIndexFile, modulePathOf } from "#/kind/index.ts";
import type { Language, ModulePath } from "#/kind/index.ts";
import type { Layout, ModuleTree } from "#/layout/index.ts";

/** @hime5 wism-rules.crossings.ends */
interface Ends {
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

const isScript = hasExtension(SOURCE_EXTENSIONS.typescript);

const directoryAt = (root: string, path: ModulePath): string =>
  joinAll(Arr.filter([root, ...path], Str.isNonEmpty));

const scriptEnds =
  (edge: Edge, file: string): Reached["endsIn"] =>
  ({ root }) => {
    const from = below(root)(edge.from);
    return pipe(
      below(root)(file),
      Option.filter(isScript),
      Option.map((inner) => ({
        from: pipe(from, Option.map(modulePathOf)),
        to: modulePathOf(inner),
        nameOf: (path) => directoryAt(root, path),
        wildcardIn: pipe(
          from,
          Option.filter((path) => edge.wildcard && isIndexFile(path)),
          Option.as("entry file"),
        ),
      })),
    );
  };

const rustEnds =
  (edge: Edge, file: string, modules: Graph["modules"]): Reached["endsIn"] =>
  ({ root }) => {
    const moduleOf = (path: string): Option.Option<ModulePath> =>
      pipe(
        below(root)(path),
        Option.filter((inner) => !Str.startsWith("bin/")(inner)),
        Option.flatMap(() => Option.fromUndefinedOr(modules[path])),
      );
    return pipe(
      Option.all({ from: moduleOf(edge.from), to: moduleOf(file) }),
      Option.map(({ from, to }) => ({
        from: Option.some(from),
        to,
        nameOf: (path) => `crate::${Arr.join(path, "::")}`,
        wildcardIn: pipe(
          Option.some("module"),
          Option.filter(() => edge.wildcard),
        ),
      })),
    );
  };

const reachedBy =
  (modules: Graph["modules"]) =>
  (edge: Edge): Option.Option<Reached> => {
    const { target } = edge;
    if (target.type === "file") {
      const { value: file } = target;
      return Option.some({ language: "typescript", file, endsIn: scriptEnds(edge, file) });
    }
    return pipe(
      Option.fromUndefinedOr(target.file),
      Option.map((file) => ({ language: "rust", file, endsIn: rustEnds(edge, file, modules) })),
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
  ({ from, to, nameOf, wildcardIn }: Ends): Crossing => {
    const shared = sharedPath(
      Option.getOrElse(from, () => []),
      to,
    );
    const entered = Arr.drop(to, shared.length);
    const directory = directoryAt(root, shared);
    return {
      edge,
      scope: `${language} ${root} ${directory}`,
      directory,
      source: pipe(from, Option.flatMap(Arr.get(shared.length))),
      entered,
      module: nameOf([...shared, ...Option.toArray(Arr.head(entered))]),
      wildcardIn,
    };
  };

export const crossingsOf =
  ({ edges, modules }: Pick<Graph, "edges" | "modules">) =>
  (layout: Layout): readonly Crossing[] => {
    const linted = new Set(layout.files);
    const reached = reachedBy(modules);
    return pipe(
      edges,
      Arr.flatMap((edge) =>
        pipe(
          reached(edge),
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
