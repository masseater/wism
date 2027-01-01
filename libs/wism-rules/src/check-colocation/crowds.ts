import { parent } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";

import type { Production, Source } from "./production/index.ts";

/** @hime5 wism-rules.crowds.most-files */
const MOST_FILES = 20;

const standsFor =
  (directory: string) =>
  ({ isEntry, place }: Source): boolean =>
    isEntry && place === directory;

export const crowdedDirectories = ({ written }: Production): readonly Finding[] =>
  pipe(
    written,
    Arr.groupBy(({ file }) => parent(file)),
    Rec.filter((held) => held.length > MOST_FILES),
    Rec.toEntries,
    Arr.map(([directory, held]) => {
      const { file } = pipe(
        held,
        Arr.findFirst(standsFor(directory)),
        Option.getOrElse(() => Arr.headNonEmpty(held)),
      );
      return {
        file,
        message: `is one of ${String(held.length)} files directly in ${directory}, more than ${String(MOST_FILES)}. Group the files that belong together into modules, each in a directory of its own.`,
      };
    }),
  );
