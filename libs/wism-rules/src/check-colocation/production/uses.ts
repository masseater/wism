import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import type { Edge, Graph } from "#/graph.ts";

import { LIBRARY, targetFile } from "./sources.ts";
import type { Source } from "./sources.ts";

/** @hime5 wism-rules.uses.everything */
const EVERYTHING = "*";

/** @hime5 wism-rules.uses.effects */
const EFFECTS = "";

/** @hime5 wism-rules.uses.default */
const DEFAULT = "default";

/** @hime5 wism-rules.uses.outside */
const OUTSIDE = "";

/** @hime5 wism-rules.uses.exported-name */
interface ExportedName {
  readonly file: string;
  readonly name: string;
}

/** @hime5 wism-rules.uses.use */
interface Use {
  readonly used: string;
  readonly by: string;
}

/** @hime5 wism-rules.uses.passing */
interface Passing {
  readonly passed: string;
  readonly as: ExportedName;
}

/** @hime5 wism-rules.uses.consumers */
export interface Consumers {
  readonly ofEffects: (file: string) => readonly string[];
  readonly ofExport: (declared: ExportedName) => readonly string[];
}

const keyOf = ({ file, name }: ExportedName): string => `${file}\n${name}`;

const takenBy = ({ names, target }: Edge): Edge["names"] => {
  if (target.type === "file") {
    return names;
  }
  return Option.match(Arr.head(target.item), {
    onNone: () => names,
    onSome: (item) =>
      pipe(
        names,
        Arr.map((taken) => ({ ...taken, name: item })),
      ),
  });
};

const usesOfWhole = (file: string, by: string): readonly Use[] =>
  pipe(
    [EVERYTHING, EFFECTS],
    Arr.map((name) => ({ used: keyOf({ file, name }), by })),
  );

const isRootEntry = ({ file, isEntry, place, tree }: Source): boolean =>
  isEntry && place === tree.root && baseName(file) !== LIBRARY;

const usesFromOutside = (sources: ReadonlyMap<string, Source>): readonly Use[] =>
  pipe(
    [...sources.values()],
    Arr.filter(isRootEntry),
    Arr.flatMap(({ file }) => usesOfWhole(file, OUTSIDE)),
  );

const usesBy =
  (sources: ReadonlyMap<string, Source>) =>
  (edge: Edge): readonly Use[] => {
    const { from } = edge;
    const file = targetFile(edge);
    return Arr.match(takenBy(edge), {
      onEmpty: () => usesOfWhole(file, from),
      onNonEmpty: (taken) =>
        pipe(
          taken,
          Arr.filter(({ as }) => Predicate.isUndefined(as) || !sources.has(from)),
          Arr.map(({ name }) => ({ used: keyOf({ file, name }), by: from })),
        ),
    });
  };

const passingsBy = (edge: Edge): readonly Passing[] => {
  const file = targetFile(edge);
  return pipe(
    takenBy(edge),
    Arr.map(({ name, as }) =>
      pipe(
        Option.fromUndefinedOr(as),
        Option.map((again) => ({
          passed: keyOf({ file, name }),
          as: { file: edge.from, name: again },
        })),
      ),
    ),
    Arr.getSomes,
  );
};

const passedOnIn = ({
  edges,
  exports,
}: Pick<Graph, "edges" | "exports">): ((used: ExportedName) => readonly ExportedName[]) => {
  const passings = pipe(edges, Arr.flatMap(passingsBy));
  const passingsOf = Map.groupBy(passings, ({ passed }) => passed);
  const named = new Set(
    pipe(
      passings,
      Arr.map(({ as }) => keyOf(as)),
    ),
  );
  const passedAs = (used: ExportedName): readonly ExportedName[] =>
    pipe(
      passingsOf.get(keyOf(used)) ?? [],
      Arr.map(({ as }) => as),
    );
  const isHidden = (reached: ExportedName): boolean =>
    reached.name === DEFAULT ||
    named.has(keyOf(reached)) ||
    Rec.has(exports[reached.file] ?? {}, reached.name);
  const passedWhole = ({ file, name }: ExportedName): readonly ExportedName[] =>
    pipe(
      passedAs({ file, name: EVERYTHING }),
      Arr.map((as) => {
        if (as.name !== EVERYTHING) {
          return Option.some(as);
        }
        return Option.liftPredicate({ file: as.file, name }, (reached) => !isHidden(reached));
      }),
      Arr.getSomes,
    );
  return (used) => [...passedAs(used), ...passedWhole(used)];
};

export const consumersIn = (
  graph: Pick<Graph, "edges" | "exports">,
  sources: ReadonlyMap<string, Source>,
): Consumers => {
  const uses = pipe(
    graph.edges,
    Arr.flatMap(usesBy(sources)),
    Arr.appendAll(usesFromOutside(sources)),
  );
  const usesOf = Map.groupBy(uses, ({ used }) => used);
  const passedOn = passedOnIn(graph);
  const usersOf = (used: ExportedName): readonly string[] =>
    pipe(
      usesOf.get(keyOf(used)) ?? [],
      Arr.map(({ by }) => by),
    );
  const reachedFrom = (declared: ExportedName): readonly ExportedName[] => {
    const reached = new Map([[keyOf(declared), declared]]);
    for (const used of reached.values()) {
      for (const next of passedOn(used)) {
        reached.set(keyOf(next), next);
      }
    }
    return [...reached.values()];
  };
  return {
    ofEffects: (file) => usersOf({ file, name: EFFECTS }),
    ofExport: (declared) =>
      pipe(
        reachedFrom(declared),
        Arr.flatMap(({ file, name }) => [
          ...usersOf({ file, name }),
          ...usersOf({ file, name: EVERYTHING }),
        ]),
        Arr.dedupe,
      ),
  };
};
