import { Array as Arr, Graph, Option, Order, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";

import type { Gravity } from "./gravity.ts";
import { listed } from "./listed.ts";
import type { Symbols } from "./production/index.ts";

const groupsIn = (symbols: readonly Symbols[]): readonly (readonly string[])[] => {
  const users = new Map<string, number>();
  const graph = Graph.undirected<readonly string[], string>((mutable) => {
    for (const { names, consumers } of symbols) {
      const declared = Graph.addNode(mutable, names);
      for (const { file } of consumers) {
        const user = users.getOrInsertComputed(file, () => Graph.addNode(mutable, []));
        Graph.addEdge(mutable, declared, user, file);
      }
    }
  });
  return pipe(
    Graph.connectedComponents(graph),
    Arr.map((nodes) =>
      pipe(
        nodes,
        Arr.map((node) => Graph.getNode(graph, node)),
        Arr.getSomes,
        Arr.flatten,
      ),
    ),
  );
};

const splitOf = (symbols: Arr.NonEmptyReadonlyArray<Symbols>): readonly Finding[] => {
  const { file } = Arr.headNonEmpty(symbols).source;
  const groups = pipe(groupsIn(symbols), Arr.map(listed), Arr.sortBy(Order.String));
  return pipe(
    Arr.tail(groups),
    Option.filter((others) => Arr.isReadonlyArrayNonEmpty(others)),
    Option.map(() => ({
      file,
      message: `declares groups that share neither code nor a file that uses them: ${Arr.join(groups, "; ")}. Give each group a file of its own.`,
    })),
    Option.toArray,
  );
};

export const scatteredExports = ({ staying }: Gravity): readonly Finding[] =>
  pipe(
    staying,
    Arr.groupBy(({ source }) => source.file),
    Rec.values,
    Arr.flatMap(splitOf),
  );
