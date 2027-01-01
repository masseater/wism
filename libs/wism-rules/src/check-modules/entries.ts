import { Array as Arr, Option, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import { atEdge } from "#/finding.ts";
import { isInsideModule } from "#/kind/index.ts";

import type { Crossing } from "./crossings.ts";

export const deepImports = (crossings: readonly Crossing[]): readonly Finding[] =>
  pipe(
    crossings,
    Arr.filter(({ entered }) => isInsideModule(entered)),
    Arr.map(({ edge, module }) =>
      atEdge(
        edge,
        `reaches into ${module} past its entry file (${edge.specifier}). Import the module's entry file instead and export what other modules use from there.`,
      ),
    ),
  );

export const wildcardExports = (crossings: readonly Crossing[]): readonly Finding[] =>
  pipe(
    crossings,
    Arr.map(({ edge, wildcardIn }) =>
      pipe(
        wildcardIn,
        Option.map((exporter) =>
          atEdge(
            edge,
            `re-exports everything from ${edge.specifier}. Name what the ${exporter} exports.`,
          ),
        ),
      ),
    ),
    Arr.getSomes,
  );
