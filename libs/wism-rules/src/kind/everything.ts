import { groupsOf, joinAll, segments } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 wism-rules.everything.globs */
interface Globs {
  readonly files: readonly string[];
  readonly allow: readonly string[];
}

/** @hime5 wism-rules.everything.names */
const NAMES: readonly string[] = ["file", "Name", "1", "_"];

/** @hime5 wism-rules.everything.depths */
const DEPTHS: readonly (readonly string[])[] = [[], ["*"], ["*", "*"], ["*", "*", "*", "*"]];

/** @hime5 wism-rules.everything.braces */
const BRACES = /^(?<before>.*)\{(?<choices>[^{}]*)\}(?<after>.*)$/u;

const alternatives = (glob: string): readonly string[] =>
  pipe(
    glob,
    groupsOf(BRACES),
    Option.match({
      onNone: () => [glob],
      onSome: ({ before = "", choices = "", after = "" }) =>
        pipe(
          choices,
          Str.split(","),
          Arr.flatMap((choice) => alternatives(`${before}${choice}${after}`)),
        ),
    }),
  );

const pathsIn = (glob: string): readonly string[] =>
  pipe(
    Arr.cartesian(NAMES, DEPTHS),
    Arr.map(([name, depth]) =>
      pipe(
        segments(glob),
        Arr.flatMap((segment) => {
          if (segment === "**") {
            return depth;
          }
          return [segment];
        }),
        joinAll,
        Str.replaceAll("*", name),
        Str.replaceAll("?", "x"),
      ),
    ),
  );

export const allowsEverything = ({ files, allow }: Globs): boolean =>
  pipe(
    files,
    Arr.flatMap(alternatives),
    Arr.flatMap(pathsIn),
    Arr.filter(matcher(files)),
    Option.liftPredicate(Arr.isReadonlyArrayNonEmpty),
    Option.getOrElse(() => pathsIn("**/*")),
    Arr.every(matcher(allow)),
  );
