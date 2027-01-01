import { joinAll, segments } from "@r_masseater/quinvaro";
import { Array as Arr } from "effect";

import { sharedPath } from "#/kind/index.ts";

const sharedDirectory = (left: string, right: string): string =>
  joinAll(sharedPath(segments(left), segments(right)));

export const commonDirectory = (directories: Arr.NonEmptyReadonlyArray<string>): string =>
  Arr.reduce(Arr.tailNonEmpty(directories), Arr.headNonEmpty(directories), sharedDirectory);
