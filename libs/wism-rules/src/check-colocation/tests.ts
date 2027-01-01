import { baseName, endsWithAny, isInside, join } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import type { Graph } from "#/graph.ts";

import { commonDirectory, linksIn } from "./production/index.ts";
import type { Link, Production, Source } from "./production/index.ts";

const isTest = endsWithAny([".test.ts", ".test.tsx"]);

const isFixture = Str.endsWith(".test.fixture.ts");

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

const strayTests = (production: Production, links: readonly Link[]): readonly Finding[] => {
  const held = new Set(
    pipe(
      production.written,
      Arr.map(({ place }) => place),
    ),
  );
  const imported = Map.groupBy(
    pipe(
      links,
      Arr.filter(({ target }) => !target.isTest),
    ),
    ({ from }) => from.file,
  );
  return pipe(
    unpaired(sourcesWith(production, isTest), production.written),
    Arr.map((test) => {
      const places = pipe(
        imported.get(test.file) ?? [],
        Arr.map(({ target }) => target.place),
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
      message: `tests only what ${home} holds. Move it there.`,
    })),
  );
};

const strayFixtures = (production: Production, links: readonly Link[]): readonly Finding[] => {
  const users = Map.groupBy(links, ({ target }) => target.file);
  return pipe(
    unpaired(sourcesWith(production, isFixture), sourcesWith(production, isTest)),
    Arr.map((fixture) =>
      strayFrom(
        fixture,
        pipe(
          users.get(fixture.file) ?? [],
          Arr.map(({ from }) => from.place),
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
): readonly Finding[] => {
  const links = pipe(
    linksIn(edges, production),
    Arr.filter(({ from }) => from.isTest),
  );
  return [...strayTests(production, links), ...strayFixtures(production, links)];
};
