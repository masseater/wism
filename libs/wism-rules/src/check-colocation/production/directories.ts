import { joinAll, segments } from "@r_masseater/quinvaro";
import { Array as Arr, pipe } from "effect";

const sharedDirectory = (left: string, right: string): string =>
  pipe(
    Arr.zip(segments(left), segments(right)),
    Arr.takeWhile(([one, other]) => one === other),
    Arr.map(([name]) => name),
    joinAll,
  );

export const commonDirectory = (directories: Arr.NonEmptyReadonlyArray<string>): string =>
  Arr.reduce(Arr.tailNonEmpty(directories), Arr.headNonEmpty(directories), sharedDirectory);
