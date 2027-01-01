import {
  ancestors,
  baseName,
  below,
  hasExtension,
  parent,
  withoutExtension,
} from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import type { Edge, Graph } from "#/graph.ts";
import { SOURCE_EXTENSIONS, isIndexFile } from "#/kind/index.ts";
import type { Language } from "#/kind/index.ts";
import type { Layout, ModuleTree } from "#/layout/index.ts";

/** @hime5 wism-rules.sources.source */
export interface Source {
  readonly file: string;
  readonly tree: ModuleTree;
  readonly place: string;
  readonly isEntry: boolean;
  readonly isCrateRoot: boolean;
  readonly isTest: boolean;
}

type Standing = Pick<Source, "place" | "isEntry" | "isCrateRoot">;

/** @hime5 wism-rules.sources.crate-roots */
const CRATE_ROOTS: readonly string[] = ["lib.rs", "main.rs"];

const isBinary = Str.startsWith("bin/");

const scriptStanding = (file: string): Standing => ({
  place: parent(file),
  isEntry: isIndexFile(file),
  isCrateRoot: false,
});

const rustStanding =
  (directories: ReadonlySet<string>) =>
  (file: string, inner: string): Option.Option<Standing> => {
    const module = withoutExtension(file);
    const isCrateRoot = Arr.contains(CRATE_ROOTS, inner);
    const hasDirectory = !isCrateRoot && directories.has(module);
    const standing = {
      isEntry: isCrateRoot || hasDirectory || baseName(file) === "mod.rs",
      isCrateRoot,
    };
    if (isBinary(inner)) {
      return Option.none();
    }
    if (hasDirectory) {
      return Option.some({ place: module, ...standing });
    }
    return Option.some({ place: parent(file), ...standing });
  };

const directoriesAround = (files: readonly string[]): ReadonlySet<string> =>
  new Set(
    pipe(
      files,
      Arr.map(parent),
      Arr.dedupe,
      Arr.flatMap((directory) => [directory, ...ancestors(directory)]),
    ),
  );

const isNamedTest = (file: string): boolean => Str.includes(".test.")(baseName(file));

export const targetFile = ({ target }: Edge): string => {
  if (target.type === "file") {
    return target.value;
  }
  return target.file ?? "";
};

const testOnlyFiles = ({
  edges,
  exports,
}: Pick<Graph, "edges" | "exports">): ReadonlySet<string> => {
  const inTests = new Set<string>();
  const inProduction = new Set(Rec.keys(exports));
  for (const edge of edges) {
    const { from, isTest } = edge;
    if (isTest) {
      inTests.add(from);
    } else {
      inProduction.add(from).add(targetFile(edge));
    }
  }
  return inTests.difference(inProduction);
};

export const sourcesOf =
  (graph: Pick<Graph, "edges" | "exports">) =>
  ({ files, treesIn }: Layout): ReadonlyMap<string, Source> => {
    const inTests = testOnlyFiles(graph);
    const standIn: Readonly<
      Record<Language, (file: string, inner: string) => Option.Option<Standing>>
    > = {
      typescript: (file) => Option.some(scriptStanding(file)),
      rust: rustStanding(directoriesAround(files)),
    };
    const languages = pipe(SOURCE_EXTENSIONS, Rec.map(hasExtension), Rec.toEntries);
    const sourceOf = (file: string): Option.Option<Source> =>
      pipe(
        languages,
        Arr.findFirst(([, isSource]) => isSource(file)),
        Option.flatMap(([language]) =>
          pipe(
            treesIn[language](file),
            Arr.findFirst((tree) =>
              pipe(
                below(tree.root)(file),
                Option.flatMap((inner) => standIn[language](file, inner)),
                Option.map(({ place, isEntry, isCrateRoot }) => ({
                  file,
                  tree,
                  place,
                  isEntry,
                  isCrateRoot,
                  isTest: isNamedTest(file) || (!isEntry && inTests.has(file)),
                })),
              ),
            ),
          ),
        ),
      );
    return new Map(
      pipe(
        files,
        Arr.map(sourceOf),
        Arr.getSomes,
        Arr.map((source) => [source.file, source] as const),
      ),
    );
  };
