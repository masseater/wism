import { ancestors, isInside, isWithin } from "@r_masseater/quinvaro";
import { Array as Arr, Predicate, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";

import { listed } from "./listed.ts";
import { commonDirectory } from "./production/index.ts";
import type { Production, Source, Symbols } from "./production/index.ts";

const isPulledDown = ({ source: { isEntry, place }, home }: Symbols): boolean =>
  !isEntry && isInside(place)(home);

/** @hime5 wism-rules.gravity.pulled */
type Pulled = Arr.NonEmptyReadonlyArray<Symbols>;

const pulledTogether = ({ symbols }: Production): readonly Pulled[] =>
  pipe(
    symbols,
    Arr.filter(isPulledDown),
    Arr.groupBy(({ source: { file }, home }) => `${file}\n${home}`),
    Rec.values,
  );

export const pulledSymbols = (production: Production): readonly Finding[] =>
  pipe(
    pulledTogether(production),
    Arr.map((pulled) => {
      const {
        source: { file },
        home,
      } = Arr.headNonEmpty(pulled);
      return Arr.match(
        pipe(
          pulled,
          Arr.flatMap(({ names }) => names),
        ),
        {
          onEmpty: () => ({ file, message: `is used only inside ${home}. Move it there.` }),
          onNonEmpty: (names) => ({
            file,
            message: `declares ${listed(names)}, used only inside ${home}. Move that code there.`,
          }),
        },
      );
    }),
  );

export const stayingSymbols = ({ symbols }: Production): readonly Symbols[] =>
  pipe(
    symbols,
    Arr.filter((found) => !found.source.isEntry && !isPulledDown(found)),
  );

/** @hime5 wism-rules.gravity.module */
interface Module {
  readonly entry: Source;
  readonly home: string;
}

const modulesAround = ({ source: { place, tree } }: Symbols): readonly string[] =>
  pipe(
    [place, ...ancestors(place)],
    Arr.takeWhile((directory) => isInside(tree.root)(directory)),
  );

const homesOfModules = ({ symbols }: Production): ReadonlyMap<string, string> => {
  const homes = new Map<string, string>();
  for (const found of symbols) {
    for (const directory of modulesAround(found)) {
      const isOwn = isWithin(directory);
      for (const { place } of found.consumers) {
        if (!isOwn(place)) {
          homes.set(directory, commonDirectory([homes.get(directory) ?? place, place]));
        }
      }
    }
  }
  return homes;
};

const misplacedModules = (production: Production): ReadonlyMap<string, Module> => {
  const homes = homesOfModules(production);
  const misplaced = new Map<string, Module>();
  for (const entry of production.written) {
    const { place, isEntry } = entry;
    const home = homes.get(place) ?? "";
    if (isEntry && !isWithin(home)(place)) {
      misplaced.set(place, { entry, home });
    }
  }
  return misplaced;
};

export const pulledModules = (production: Production): readonly Finding[] => {
  const misplaced = misplacedModules(production);
  const movesAlong = ({ entry, home }: Module): boolean =>
    pipe(
      ancestors(entry.place),
      Arr.some((directory) => {
        const around = misplaced.get(directory);
        return Predicate.isNotUndefined(around) && isWithin(home)(around.home);
      }),
    );
  return pipe(
    [...misplaced.values()],
    Arr.filter((module) => !movesAlong(module)),
    Arr.map(({ entry: { file, place }, home }) => ({
      file,
      message: `is the entry file of ${place}, used only inside ${home}. Move the directory into ${home}.`,
    })),
  );
};
