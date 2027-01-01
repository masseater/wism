import type { Finding } from "#/finding.ts";
import type { Graph } from "#/graph.ts";
import type { Layout } from "#/layout/index.ts";

import { crowdedDirectories } from "./crowds.ts";
import { declaringEntries, importsOfOwnEntry } from "./entries.ts";
import { gravityIn, pulledModules, pulledSymbols } from "./gravity.ts";
import { scatteredExports } from "./groups.ts";
import { productionOf } from "./production/index.ts";
import { strayFromSubjects } from "./tests.ts";

/** @hime5 wism-rules.colocation.rule-name */
type RuleName =
  | "crowded-module"
  | "entry-reexport-only"
  | "no-ancestor-entry-import"
  | "module-lca"
  | "symbol-lca"
  | "cohesive-exports"
  | "colocated-test";

export const checkColocation =
  (graph: Pick<Graph, "edges" | "exports" | "tests">) =>
  (layout: Layout): Readonly<Record<RuleName, readonly Finding[]>> => {
    const production = productionOf(graph)(layout);
    const gravity = gravityIn(production);
    return {
      "crowded-module": crowdedDirectories(production),
      "entry-reexport-only": declaringEntries(production, graph.exports),
      "no-ancestor-entry-import": importsOfOwnEntry(production),
      "module-lca": pulledModules(gravity),
      "symbol-lca": pulledSymbols(gravity),
      "cohesive-exports": scatteredExports(gravity),
      "colocated-test": strayFromSubjects(graph.edges, production),
    };
  };
