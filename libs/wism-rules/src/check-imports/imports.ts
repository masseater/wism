import type { defineRule } from "@r_masseater/wism";
import { Array as Arr, String as Str, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import type { Layout } from "#/layout/index.ts";

type GraphEdge = Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["edges"][number];

/** @hime5 wism.imports.public-api */
export const PUBLIC_API = "public-api";

/** @hime5 wism.imports.wildcard-export */
export const WILDCARD_EXPORT = "wildcard-export";

/** @hime5 wism.imports.link-target */
export const LINK_TARGET = "link-target";

/** @hime5 wism.imports.markdown */
const MARKDOWN = ".md";

const linkFinding = (edge: GraphEdge): Finding => ({
  path: edge.from,
  line: edge.line,
  column: edge.column,
  rule: LINK_TARGET,
  message: `links to ${edge.specifier}, where no file is tracked.`,
});

export const checkImports =
  (edges: readonly GraphEdge[]) =>
  (layout: Layout): readonly Finding[] =>
    pipe(
      edges,
      Arr.filter(
        (edge) =>
          edge.target.type === "file" &&
          Str.endsWith(MARKDOWN)(Str.toLowerCase(edge.from)) &&
          !layout.exists(edge.target.value),
      ),
      Arr.map(linkFinding),
    );
