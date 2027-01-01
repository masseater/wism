import { isWithin } from "@r_masseater/quinvaro";
import { Array as Arr, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import { atEdge } from "#/finding.ts";
import type { Graph } from "#/graph.ts";

import { listed } from "./listed.ts";
import { otherFilesIn } from "./neighbours.ts";
import { linksIn } from "./production/index.ts";
import type { Production } from "./production/index.ts";

export const declaringEntries = (
  production: Production,
  exports: Graph["exports"],
): readonly Finding[] => {
  const holdsOthers = otherFilesIn(production);
  return pipe(
    production.written,
    Arr.filter((source) => source.isEntry && !source.isCrateRoot && holdsOthers(source)),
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
        `imports ${target.file}, the entry file of a directory around this file. Import what this file uses from the file that declares it or, when that file is inside another module, from the entry file of that module.`,
      ),
    ),
  );
