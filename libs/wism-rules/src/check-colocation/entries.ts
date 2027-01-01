import { ancestors, isWithin } from "@r_masseater/quinvaro";
import { Array as Arr, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import { atEdge } from "#/finding.ts";
import type { Graph } from "#/graph.ts";
import { linksIn } from "#/production/index.ts";
import type { Production, Source } from "#/production/index.ts";

import { listed } from "./listed.ts";

const keyIn = ({ tree: { language, root } }: Source, directory: string): string =>
  Arr.join([language, root, directory], "\n");

const sharedPlaces = ({ written }: Production): ReadonlySet<string> => {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const source of written) {
    for (const directory of [source.place, ...ancestors(source.place)]) {
      const key = keyIn(source, directory);
      if (seen.has(key)) {
        shared.add(key);
      }
      seen.add(key);
    }
  }
  return shared;
};

export const declaringEntries = (
  production: Production,
  exports: Graph["exports"],
): readonly Finding[] => {
  const shared = sharedPlaces(production);
  return pipe(
    production.written,
    Arr.filter(
      (source) => source.isEntry && !source.isCrateRoot && shared.has(keyIn(source, source.place)),
    ),
    Arr.map(({ file }) => ({ file, names: Rec.keys(exports[file] ?? {}) })),
    Arr.filter(({ names }) => Arr.isReadonlyArrayNonEmpty(names)),
    Arr.map(({ file, names }) => ({
      file,
      message: `is the entry file of a module with other files, and declares ${listed(names)} itself. Move the declarations into a file of the module and only export them again here.`,
    })),
  );
};

export const importsOfOwnEntry = (production: Production): readonly Finding[] =>
  pipe(
    linksIn(production.imports, production),
    Arr.filter(
      ({ from, target }) =>
        from.tree.language === "typescript" && target.isEntry && isWithin(target.place)(from.place),
    ),
    Arr.map(({ edge, target }) =>
      atEdge(
        edge,
        `imports ${target.file}, the entry file of a directory around this file. Import the file that declares what this one uses.`,
      ),
    ),
  );
