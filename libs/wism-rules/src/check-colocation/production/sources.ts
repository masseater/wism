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

/** @hime5 wism-rules.sources.library */
export const LIBRARY = "lib.rs";

/** @hime5 wism-rules.sources.crate-roots */
const CRATE_ROOTS: readonly string[] = [LIBRARY, "main.rs"];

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

/** @hime5 wism-rules.sources.languages */
const LANGUAGES = pipe(SOURCE_EXTENSIONS, Rec.map(hasExtension), Rec.toEntries);

const languageOf = (file: string): Option.Option<Language> =>
  pipe(
    LANGUAGES,
    Arr.findFirst(([, isWrittenIn]) => isWrittenIn(file)),
    Option.map(([language]) => language),
  );

export const isInLanguageOfTarget = (edge: Edge): boolean => {
  const isRust = pipe(
    edge,
    targetFile,
    languageOf,
    Option.exists((language) => language === "rust"),
  );
  return (edge.target.type === "module") === isRust;
};

const inTestsOnly = ({ edges, exports }: Pick<Graph, "edges" | "exports">): ReadonlySet<string> => {
  const inTests = new Set<string>();
  const inProduction = new Set(Rec.keys(exports));
  for (const edge of edges) {
    const { from, isTest } = edge;
    const file = targetFile(edge);
    if (isTest) {
      inTests.add(from).add(file);
    } else {
      inProduction.add(from).add(file);
    }
  }
  return inTests.difference(inProduction);
};

const testsAmong = (
  graph: Pick<Graph, "edges" | "exports">,
  files: readonly string[],
): ((file: string, standing: Standing) => boolean) => {
  const inTests = inTestsOnly(graph);
  const isInTests = (file: string): boolean => isNamedTest(file) || inTests.has(file);
  const producing = pipe(
    files,
    Arr.filter((file) => Option.isSome(languageOf(file)) && !isInTests(file)),
    directoriesAround,
  );
  return (file, { isEntry, place }) => isInTests(file) && !(isEntry && producing.has(place));
};

export const sourcesOf =
  (graph: Pick<Graph, "edges" | "exports">) =>
  ({ files, treesIn }: Layout): ReadonlyMap<string, Source> => {
    const isTest = testsAmong(graph, files);
    const standIn: Readonly<
      Record<Language, (file: string, inner: string) => Option.Option<Standing>>
    > = {
      typescript: (file) => Option.some(scriptStanding(file)),
      rust: rustStanding(directoriesAround(files)),
    };
    const sourceIn = (file: string, language: Language): Option.Option<Source> =>
      pipe(
        treesIn[language](file),
        Arr.findFirst((tree) =>
          pipe(
            below(tree.root)(file),
            Option.flatMap((inner) => standIn[language](file, inner)),
            Option.map((standing) => ({ file, tree, ...standing, isTest: isTest(file, standing) })),
          ),
        ),
      );
    return new Map(
      pipe(
        files,
        Arr.map((file) =>
          pipe(
            languageOf(file),
            Option.flatMap((language) => sourceIn(file, language)),
          ),
        ),
        Arr.getSomes,
        Arr.map((source) => [source.file, source] as const),
      ),
    );
  };
