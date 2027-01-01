import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import type { Edge, Graph } from "#/graph.ts";
import type { Layout } from "#/layout/index.ts";

import { commonDirectory } from "./directories.ts";
import { sourcesOf, targetFile } from "./sources.ts";
import type { Source } from "./sources.ts";
import { consumersIn } from "./uses.ts";
import type { Consumers } from "./uses.ts";

/** @hime5 wism-rules.production.consumer */
interface Consumer {
  readonly file: string;
  readonly place: string;
}

/** @hime5 wism-rules.production.symbols */
export interface Symbols {
  readonly source: Source;
  readonly names: readonly string[];
  readonly consumers: readonly Consumer[];
  readonly home: string;
}

/** @hime5 wism-rules.production.link */
export interface Link {
  readonly edge: Edge;
  readonly from: Source;
  readonly target: Source;
}

/** @hime5 wism-rules.production.production */
export interface Production {
  readonly sources: ReadonlyMap<string, Source>;
  readonly written: readonly Source[];
  readonly imports: readonly Edge[];
  readonly symbols: readonly Symbols[];
}

export const linksIn = (
  edges: readonly Edge[],
  { sources }: Pick<Production, "sources">,
): readonly Link[] => {
  const sourceAt = (file: string): Option.Option<Source> =>
    Option.fromUndefinedOr(sources.get(file));
  return pipe(
    edges,
    Arr.map((edge) =>
      pipe(
        Option.all({
          from: sourceAt(edge.from),
          target: pipe(edge, targetFile, sourceAt),
        }),
        Option.filter(({ from, target }) => from.tree === target.tree),
        Option.map(({ from, target }) => ({ edge, from, target })),
      ),
    ),
    Arr.getSomes,
  );
};

const isTestSource = (sources: ReadonlyMap<string, Source>, file: string): boolean =>
  pipe(
    Option.fromUndefinedOr(sources.get(file)),
    Option.exists(({ isTest }) => isTest),
  );

const isInLanguageOf = ({ target }: Edge, { tree }: Source): boolean =>
  (target.type === "module") === (tree.language === "rust");

const importsIn = (edges: Graph["edges"], sources: ReadonlyMap<string, Source>): readonly Edge[] =>
  pipe(
    edges,
    Arr.filter((edge) => {
      const { from, isTest } = edge;
      const file = targetFile(edge);
      const target = sources.get(file);
      return (
        !isTest &&
        from !== file &&
        Predicate.isNotUndefined(target) &&
        isInLanguageOf(edge, target) &&
        !isTestSource(sources, from)
      );
    }),
  );

const placedIn =
  (sources: ReadonlyMap<string, Source>, { tree }: Source) =>
  (file: string): Consumer =>
    pipe(
      Option.fromUndefinedOr(sources.get(file)),
      Option.filter((consumer) => consumer.tree === tree),
      Option.match({
        onNone: () => ({ file, place: tree.root }),
        onSome: ({ place }) => ({ file, place }),
      }),
    );

const symbolsOf =
  (sources: ReadonlyMap<string, Source>) =>
  (source: Source, names: readonly string[], files: readonly string[]): readonly Symbols[] => {
    const consumers = pipe(files, Arr.map(placedIn(sources, source)));
    return Arr.match(consumers, {
      onEmpty: () => [],
      onNonEmpty: (found) => [
        {
          source,
          names,
          consumers: found,
          home: commonDirectory(
            pipe(
              found,
              Arr.map(({ place }) => place),
            ),
          ),
        },
      ],
    });
  };

/** @hime5 wism-rules.production.used-name */
interface UsedName {
  readonly name: string;
  readonly files: readonly string[];
}

const componentsOf = (exports: Readonly<Record<string, number>>): readonly (readonly string[])[] =>
  pipe(
    Rec.keys(exports),
    Arr.groupBy((name) => String(exports[name])),
    Rec.values,
  );

const usedNames =
  (consumers: Consumers, file: string) =>
  (names: readonly string[]): readonly UsedName[] =>
    pipe(
      names,
      Arr.map((name) => ({
        name,
        files: pipe(
          consumers.ofExport({ file, name }),
          Arr.filter((user) => user !== file),
        ),
      })),
      Arr.filter(({ files }) => Arr.isReadonlyArrayNonEmpty(files)),
    );

export const productionOf =
  (graph: Pick<Graph, "edges" | "exports">) =>
  (layout: Layout): Production => {
    const sources = sourcesOf(graph)(layout);
    const written = pipe(
      [...sources.values()],
      Arr.filter(({ isTest }) => !isTest),
    );
    const imports = importsIn(graph.edges, sources);
    const consumers = consumersIn({ edges: imports, exports: graph.exports }, sources);
    const gather = symbolsOf(sources);
    const symbols = pipe(
      written,
      Arr.flatMap((source) =>
        Option.match(Rec.get(graph.exports, source.file), {
          onNone: () => gather(source, [], consumers.ofEffects(source.file)),
          onSome: (exports) =>
            pipe(
              componentsOf(exports),
              Arr.map(usedNames(consumers, source.file)),
              Arr.flatMap((used) =>
                gather(
                  source,
                  pipe(
                    used,
                    Arr.map(({ name }) => name),
                  ),
                  pipe(
                    used,
                    Arr.flatMap(({ files }) => files),
                  ),
                ),
              ),
            ),
        }),
      ),
    );
    return { sources, written, imports, symbols };
  };
