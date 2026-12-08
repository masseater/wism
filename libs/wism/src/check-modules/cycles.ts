import { Array as Arr, Option, Order, Record as Rec, pipe } from "effect";

import type { GraphEdge } from "#/config/index.ts";
import type { Finding } from "#/finding.ts";
import { memoize } from "#/memo.ts";

/**
 * Rule that modules of one tree do not import each other in a cycle.
 * @hime5 wism.cycles.module-cycle
 */
export const MODULE_CYCLE = "module-cycle";

/** One import between two modules of a tree. */
export interface Step {
  readonly group: string;
  readonly source: string;
  readonly target: string;
  readonly edge: GraphEdge;
}

/** Modules by the modules they import. */
type Graph = Readonly<Record<string, readonly string[]>>;

/** Builds the import graph of a set of steps. */
const graphOf = (steps: readonly Step[]): Graph =>
  pipe(
    Arr.groupBy(steps, ({ source }) => source),
    Rec.map((from) =>
      pipe(
        from,
        Arr.map(({ target }) => target),
        Arr.dedupe,
      ),
    ),
  );

/** Lists the modules a module imports. */
const nextOf =
  (graph: Graph) =>
  (node: string): readonly string[] =>
    Option.getOrElse(Rec.get(graph, node), (): readonly string[] => []);

/** Collects every module reachable from a frontier. */
const walk =
  (next: (node: string) => readonly string[]) =>
  (seen: ReadonlySet<string>, frontier: readonly string[]): ReadonlySet<string> =>
    Arr.match(frontier, {
      onEmpty: () => seen,
      onNonEmpty: (nodes) => {
        const fresh = pipe(
          nodes,
          Arr.flatMap(next),
          Arr.dedupe,
          Arr.filter((node) => !seen.has(node)),
        );
        return walk(next)(new Set([...seen, ...fresh]), fresh);
      },
    });

/** Remembers which modules each module reaches. */
const reachOf = (graph: Graph): ((node: string) => ReadonlySet<string>) => {
  const next = nextOf(graph);
  return memoize((node) => walk(next)(new Set(), [node]));
};

/** Reports the modules of one tree that import each other in a cycle. */
const groupFindings = (group: string, steps: readonly Step[]): readonly Finding[] => {
  const reach = reachOf(graphOf(steps));
  const membersOf = (node: string): readonly string[] =>
    pipe(
      Arr.fromIterable(reach(node)),
      Arr.filter((other) => reach(other).has(node)),
      Arr.sortBy(Order.String),
    );
  return pipe(
    steps,
    Arr.filter(({ source, target }) => reach(target).has(source)),
    Arr.map(({ source, edge }) => ({
      path: edge.from,
      line: edge.line,
      column: edge.column,
      rule: MODULE_CYCLE,
      message: `is part of an import cycle between the modules ${Arr.join(membersOf(source), ", ")} of ${group}. Move what they share into a module that both of them import.`,
    })),
  );
};

/** Reports every cycle between modules, tree by tree. */
export const cycleFindings = (steps: readonly Step[]): readonly Finding[] =>
  pipe(
    Arr.groupBy(steps, ({ group }) => group),
    Rec.toEntries,
    Arr.flatMap(([group, members]) => groupFindings(group, members)),
  );
