import type { Finding } from "#/finding.ts";
import type { Graph } from "#/graph.ts";
import type { Layout } from "#/layout/index.ts";
import { productionOf } from "#/production/index.ts";

import { crowdedDirectories } from "./crowds.ts";
import { declaringEntries, importsOfOwnEntry } from "./entries.ts";
import { pulledModules, pulledSymbols } from "./gravity.ts";
import { scatteredExports } from "./groups.ts";
import { strayFromSubjects } from "./tests.ts";

/** @hime5 wism-rules.check-colocation.rule-name */
type RuleName =
  | "crowded-module"
  | "entry-reexport-only"
  | "no-ancestor-entry-import"
  | "module-lca"
  | "symbol-lca"
  | "cohesive-exports"
  | "colocated-test";

export const checkColocation =
  (graph: Pick<Graph, "edges" | "exports">) =>
  (layout: Layout): Readonly<Record<RuleName, readonly Finding[]>> => {
    const production = productionOf(graph)(layout);
    return {
      "crowded-module": crowdedDirectories(production),
      "entry-reexport-only": declaringEntries(production, graph.exports),
      "no-ancestor-entry-import": importsOfOwnEntry(production),
      "module-lca": pulledModules(production),
      "symbol-lca": pulledSymbols(production),
      "cohesive-exports": scatteredExports(production),
      "colocated-test": strayFromSubjects(graph.edges, production),
    };
  };
