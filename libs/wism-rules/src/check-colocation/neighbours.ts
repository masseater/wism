import { ancestors } from "@r_masseater/quinvaro";
import { Array as Arr } from "effect";

import type { Production, Source } from "./production/index.ts";

const keyIn = ({ tree: { language, root } }: Source, directory: string): string =>
  Arr.join([language, root, directory], "\n");

export const otherFilesIn = ({ written }: Production): ((entry: Source) => boolean) => {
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
  return (entry) => shared.has(keyIn(entry, entry.place));
};
