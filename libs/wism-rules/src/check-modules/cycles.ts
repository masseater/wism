import { Array as Arr, Graph, Option, Order, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import { atEdge } from "#/finding.ts";
import type { Edge } from "#/graph.ts";

import type { Crossing } from "./crossings.ts";

/** @hime5 wism-rules.cycles.step */
interface Step extends Pick<Crossing, "edge" | "scope" | "directory"> {
  readonly source: string;
  readonly target: string;
}

const stepOf = ({ edge, scope, directory, source, entered }: Crossing): Option.Option<Step> =>
  pipe(
    Option.all({ source, target: Arr.head(entered) }),
    Option.map((ends) => ({ edge, scope, directory, source: ends.source, target: ends.target })),
  );

const cyclesOf = (steps: readonly Step[]): ReadonlyMap<string, readonly string[]> => {
  const nodes = new Map<string, number>();
  const graph = Graph.directed<string, Edge>((mutable) => {
    const nodeOf = (name: string): number =>
      nodes.getOrInsertComputed(name, () => Graph.addNode(mutable, name));
    for (const { source, target, edge } of steps) {
      Graph.addEdge(mutable, nodeOf(source), nodeOf(target), edge);
    }
  });
  return pipe(
    Graph.stronglyConnectedComponents(graph),
    Arr.flatMap((component) => {
      const members = pipe(
        component,
        Arr.map((node) => Graph.getNode(graph, node)),
        Arr.getSomes,
        Arr.sortBy(Order.String),
      );
      return pipe(
        members,
        Arr.map((name) => [name, members] as const),
      );
    }),
    (entries) => new Map(entries),
  );
};

const importsOnCycles = (steps: readonly Step[]): readonly Finding[] => {
  const cycles = cyclesOf(steps);
  return pipe(
    steps,
    Arr.filter(({ source, target }) => cycles.get(source) === cycles.get(target)),
    Arr.map(({ edge, directory, source }) =>
      atEdge(
        edge,
        `is part of an import cycle between the modules ${Arr.join(cycles.get(source) ?? [], ", ")} of ${directory}. Move what they share into a module that both of them import.`,
      ),
    ),
  );
};

export const moduleCycles = (crossings: readonly Crossing[]): readonly Finding[] =>
  pipe(
    crossings,
    Arr.map(stepOf),
    Arr.getSomes,
    Arr.groupBy(({ scope }) => scope),
    Rec.values,
    Arr.flatMap(importsOnCycles),
  );
