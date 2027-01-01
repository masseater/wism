import type { Finding } from "#/finding.ts";
import type { Graph } from "#/graph.ts";
import type { Layout } from "#/layout/index.ts";

import { crossingsOf } from "./crossings.ts";
import { moduleCycles } from "./cycles.ts";
import { deepImports, wildcardExports } from "./entries.ts";

export const checkModules =
  (graph: Pick<Graph, "edges" | "modules">) =>
  (
    layout: Layout,
  ): Readonly<Record<"public-api" | "wildcard-export" | "module-cycle", readonly Finding[]>> => {
    const crossings = crossingsOf(graph)(layout);
    return {
      "public-api": deepImports(crossings),
      "wildcard-export": wildcardExports(crossings),
      "module-cycle": moduleCycles(crossings),
    };
  };
