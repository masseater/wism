import { ancestors, isInside, isWithin, parent } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";

import { listed } from "./listed.ts";
import { otherFilesIn } from "./neighbours.ts";
import { commonDirectory } from "./production/index.ts";
import type { Production, Source, Symbols } from "./production/index.ts";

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

const levelIn = (production: Production): ((source: Source) => Option.Option<string>) => {
  const holdsOthers = otherFilesIn(production);
  return (source) => {
    const { isEntry, place, tree } = source;
    if (!isEntry) {
      return Option.some(place);
    }
    return pipe(
      Option.some(parent(place)),
      Option.filter(() => place !== tree.root && !holdsOthers(source)),
    );
  };
};

/** @hime5 wism-rules.gravity.gravity */
export interface Gravity {
  readonly misplaced: ReadonlyMap<string, Module>;
  readonly pulled: readonly Symbols[];
  readonly staying: readonly Symbols[];
}

export const gravityIn = (production: Production): Gravity => {
  const misplaced = misplacedModules(production);
  const levelOf = levelIn(production);
  const isPulled = ({ source, home }: Symbols): boolean =>
    pipe(
      levelOf(source),
      Option.exists((level) => isInside(level)(home)),
    );
  const movesWhole = ({ source: { isEntry, place } }: Symbols): boolean =>
    isEntry && misplaced.has(place);
  const judged = pipe(
    production.symbols,
    Arr.filter(({ source }) => Option.isSome(levelOf(source))),
  );
  return {
    misplaced,
    pulled: pipe(
      judged,
      Arr.filter((found) => isPulled(found) && !movesWhole(found)),
    ),
    staying: pipe(
      judged,
      Arr.filter((found) => !isPulled(found) || movesWhole(found)),
    ),
  };
};

export const pulledSymbols = ({ pulled }: Gravity): readonly Finding[] =>
  pipe(
    pulled,
    Arr.groupBy(({ source: { file }, home }) => `${file}\n${home}`),
    Rec.values,
    Arr.map((together) => {
      const {
        source: { file },
        home,
      } = Arr.headNonEmpty(together);
      return Arr.match(
        pipe(
          together,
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

export const pulledModules = ({ misplaced }: Gravity): readonly Finding[] => {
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
