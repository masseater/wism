import type { Finding } from "#/finding.ts";
import type { Graph } from "#/graph.ts";
import type { Layout } from "#/layout/index.ts";

import { crossingsOf } from "./crossings.ts";
import { moduleCycles } from "./cycles.ts";
import { deepImports, wildcardExports } from "./entries.ts";

/** @hime5 wism-rules.check-modules.found */
interface ModuleFindings {
  readonly "public-api": readonly Finding[];
  readonly "wildcard-export": readonly Finding[];
  readonly "module-cycle": readonly Finding[];
}

export const checkModules =
  ({ edges }: Pick<Graph, "edges">) =>
  (layout: Layout): ModuleFindings => {
    const crossings = crossingsOf(edges)(layout);
    return {
      "public-api": deepImports(crossings),
      "wildcard-export": wildcardExports(crossings),
      "module-cycle": moduleCycles(crossings),
    };
  };
