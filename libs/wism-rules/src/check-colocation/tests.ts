import { SCRIPT_EXTENSIONS, TEST_FILE_MARKER } from "@r_masseater/glossary";
import { baseName, endsWithAny, isInside, isTestFile, isWithin, join } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import type { Edge, Graph } from "#/graph.ts";
import { languageOf } from "#/kind/index.ts";

import { commonDirectory, placedIn, targetFile } from "./production/index.ts";
import type { Production, Source } from "./production/index.ts";

const isFixture = endsWithAny(
  pipe(
    SCRIPT_EXTENSIONS,
    Arr.map((extension) => `${TEST_FILE_MARKER}.fixture${extension}`),
  ),
);

const subjectOf = ({ file, place }: Source): string => {
  const [stem] = Str.split(baseName(file), ".");
  return join(place)(stem);
};

const deepest = (directories: readonly string[]): readonly string[] =>
  pipe(
    directories,
    Arr.filter((directory) => !pipe(directories, Arr.some(isInside(directory)))),
  );

/** @hime5 wism-rules.tests.stray */
interface Stray {
  readonly test: Source;
  readonly home: string;
}

const strayFrom = (test: Source, places: readonly string[]): Option.Option<Stray> =>
  pipe(
    Option.liftPredicate(places, Arr.isReadonlyArrayNonEmpty),
    Option.map(commonDirectory),
    Option.filter((home) => home !== test.place),
    Option.map((home) => ({ test, home })),
  );

const unpaired = (files: readonly Source[], partners: readonly Source[]): readonly Source[] => {
  const subjects = new Set(pipe(partners, Arr.map(subjectOf)));
  return pipe(
    files,
    Arr.filter((file) => !subjects.has(subjectOf(file))),
  );
};

const sourcesWith = (
  { sources }: Production,
  isNamed: (file: string) => boolean,
): readonly Source[] =>
  pipe(
    [...sources.values()],
    Arr.filter(({ file }) => isNamed(file)),
  );

const importedPlaces =
  (production: Production, test: Source) =>
  (edge: Edge): Option.Option<string> => {
    const file = targetFile(edge);
    const isImported = (target: Source): boolean => target.tree === test.tree && !target.isTest;
    const isBeside = isWithin(test.tree.dir)(file) && Option.isSome(languageOf(file));
    return pipe(
      Option.fromUndefinedOr(production.sources.get(file)),
      Option.match({ onNone: () => isBeside, onSome: isImported }),
      (isCounted) => Option.liftPredicate(file, () => isCounted),
      Option.map(placedIn(production, test)),
      Option.map(({ place }) => place),
    );
  };

const strayTests = (edges: Graph["edges"], production: Production): readonly Finding[] => {
  const held = new Set(
    pipe(
      production.written,
      Arr.map(({ place }) => place),
    ),
  );
  const imports = Map.groupBy(edges, ({ from }) => from);
  return pipe(
    unpaired(sourcesWith(production, isTestFile), production.written),
    Arr.map((test) => {
      const places = pipe(
        imports.get(test.file) ?? [],
        Arr.map(importedPlaces(production, test)),
        Arr.getSomes,
      );
      return pipe(
        strayFrom(test, deepest(places)),
        Option.filter(() => !Arr.contains(places, test.place)),
      );
    }),
    Arr.getSomes,
    Arr.filter(({ test: { place }, home }) => !held.has(place) || isInside(place)(home)),
    Arr.map(({ test: { file }, home }) => ({
      file,
      message: `tests code in ${home} or around it, and none beside itself. Move it there.`,
    })),
  );
};

const strayFixtures = (edges: Graph["edges"], production: Production): readonly Finding[] => {
  const isUser = ({ from }: Edge): boolean =>
    pipe(
      Option.fromUndefinedOr(production.sources.get(from)),
      Option.match({ onNone: () => true, onSome: (user) => user.isTest }),
    );
  const users = Map.groupBy(pipe(edges, Arr.filter(isUser)), targetFile);
  return pipe(
    unpaired(sourcesWith(production, isFixture), sourcesWith(production, isTestFile)),
    Arr.map((fixture) =>
      strayFrom(
        fixture,
        pipe(
          users.get(fixture.file) ?? [],
          Arr.map(({ from }) => placedIn(production, fixture)(from).place),
        ),
      ),
    ),
    Arr.getSomes,
    Arr.map(({ test: { file }, home }) => ({
      file,
      message: `is a fixture of the tests in ${home}. Move it there.`,
    })),
  );
};

export const strayFromSubjects = (
  edges: Graph["edges"],
  production: Production,
): readonly Finding[] => [...strayTests(edges, production), ...strayFixtures(edges, production)];
