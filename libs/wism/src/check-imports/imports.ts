import { baseName, below } from "@r_masseater/path-kit";
import { Array as Arr, Equal, Option, pipe } from "effect";

import type { GraphEdge } from "#/config/index.ts";
import type { Finding } from "#/finding.ts";
import { isLayer, isParted, isSliced } from "#/kind/index.ts";
import type { Layers } from "#/kind/index.ts";
import { asLayer } from "#/layout/index.ts";
import type { Instance, LayerPosition, Layout, Located } from "#/layout/index.ts";

/** @hime5 wism.imports.layer-import Rule that a layer uses only the layers below it. */
export const LAYER_IMPORT = "layer-import";

/** @hime5 wism.imports.cross-slice Rule that slices of one layer do not use each other. */
export const CROSS_SLICE = "cross-slice";

/** @hime5 wism.imports.public-api Rule that code outside a slice imports only its entry. */
export const PUBLIC_API = "public-api";

/** @hime5 wism.imports.wildcard-export Rule against entries that re-export everything from a module. */
export const WILDCARD_EXPORT = "wildcard-export";

/** @hime5 wism.imports.link-target Rule that a document link points at a tracked file. */
export const LINK_TARGET = "link-target";

/** @hime5 wism.imports.markdown Recognizes a Markdown document, whose links are checked. */
const MARKDOWN = /\.md$/iu;

/** @hime5 wism.imports.one Index of the module name after its layer in an import path. */
const ONE = 1;

interface Hop {
  readonly layers: Layers;
  readonly edge: GraphEdge;
  readonly source: LayerPosition;
  readonly target: LayerPosition;
}

interface Reach {
  readonly instance: Instance;
  readonly from: LayerPosition;
  readonly target: string;
}

const finding = (edge: GraphEdge, rule: string, message: string): Finding => ({
  path: edge.from,
  line: edge.line,
  column: edge.column,
  rule,
  message,
});

const otherSlice = ({ layers, source, target }: Omit<Hop, "edge">): boolean =>
  isSliced(layers)(target.layer) &&
  pipe(
    Option.all([source.slice, target.slice]),
    Option.exists(([from, to]) => from !== to),
  );

const indexIn = (layers: Layers, layer: string): Option.Option<number> =>
  Arr.findFirstIndex(layers.order, (name) => name === layer);

const upward = ({ layers, edge, source, target }: Hop): Finding =>
  finding(
    edge,
    LAYER_IMPORT,
    `uses the ${target.layer} layer from the ${source.layer} layer (${edge.specifier}). A layer may only use the layers below it: ${Arr.join(layers.order, ", ")}.`,
  );

const sideways = ({ edge, source, target }: Hop): Finding =>
  finding(
    edge,
    CROSS_SLICE,
    `uses the ${target.layer} slice ${Option.getOrElse(target.slice, () => "")} from the slice ${Option.getOrElse(source.slice, () => "")} (${edge.specifier}). Slices of one layer must not use each other; move what they share down a layer.`,
  );

const direction = (hop: Hop): Option.Option<Finding> =>
  pipe(
    Option.all({
      from: indexIn(hop.layers, hop.source.layer),
      to: indexIn(hop.layers, hop.target.layer),
    }),
    Option.flatMap(({ from, to }) => {
      if (to < from) {
        return Option.some(upward(hop));
      }
      if (to === from && otherSlice(hop)) {
        return Option.some(sideways(hop));
      }
      return Option.none();
    }),
  );

const wildcardFinding = (
  layout: Layout,
  edge: GraphEdge,
  { instance, position }: Located,
): Option.Option<Finding> =>
  pipe(
    asLayer(position),
    Option.filter(() => edge.wildcard && layout.isEntry(instance)(baseName(edge.from))),
    Option.map(() =>
      finding(
        edge,
        WILDCARD_EXPORT,
        `re-exports everything from ${edge.specifier}. Name what the public API exports.`,
      ),
    ),
  );

const restOf = (layout: Layout, layers: Layers, { instance, target }: Reach): string =>
  pipe(
    layout.inner(instance)(target),
    Option.flatMap(below(layers.dir)),
    Option.getOrElse(() => ""),
  );

const hidden =
  (layout: Layout, reach: Reach) =>
  (to: LayerPosition, layers: Layers): boolean =>
    pipe(
      to.inner,
      Option.exists(
        (inner) =>
          !(reach.from.layer === to.layer && Equal.equals(reach.from.slice, to.slice)) &&
          isParted(layers)(to.layer) &&
          !layout.isEntry(reach.instance)(inner) &&
          !layout.isOpen(reach.instance)(restOf(layout, layers, reach)),
      ),
    );

interface Target {
  readonly layers: Layers;
  readonly to: LayerPosition;
}

const targetOf = (layout: Layout, { instance, target }: Reach): Option.Option<Target> => {
  const layers = Option.fromNullishOr(instance.kind.layers);
  const to = asLayer(layout.locate(instance)(target));
  return Option.all({ layers, to });
};

const sliceName = ({ to }: Target): Option.Option<string> =>
  pipe(
    to.slice,
    Option.map((slice) => `${to.layer}/${slice}`),
  );

const publicApiFinding = (layout: Layout, edge: GraphEdge, reach: Reach): Option.Option<Finding> =>
  pipe(
    targetOf(layout, reach),
    Option.filter(({ layers, to }) => hidden(layout, reach)(to, layers)),
    Option.flatMap(sliceName),
    Option.map((slice) =>
      finding(
        edge,
        PUBLIC_API,
        `reaches into ${slice} past its public API (${edge.specifier}). Import the slice's entry file instead.`,
      ),
    ),
  );

const importFinding = (layout: Layout, edge: GraphEdge, reach: Reach): Option.Option<Finding> =>
  pipe(
    targetOf(layout, reach),
    Option.filter(() => Arr.contains(layout.owners(reach.target), reach.instance)),
    Option.flatMap(({ layers, to }) =>
      Option.orElse(direction({ layers, edge, source: reach.from, target: to }), () =>
        publicApiFinding(layout, edge, reach),
      ),
    ),
  );

const fileFindings = (layout: Layout, edge: GraphEdge, target: string): readonly Finding[] =>
  pipe(
    layout.located(edge.from),
    Arr.flatMap((located) => {
      const imported = pipe(
        asLayer(located.position),
        Option.flatMap((from) =>
          importFinding(layout, edge, { instance: located.instance, from, target }),
        ),
      );
      return Arr.appendAll(
        Option.toArray(wildcardFinding(layout, edge, located)),
        Option.toArray(imported),
      );
    }),
  );

const moduleTarget = (layers: Layers, target: readonly string[]): Option.Option<LayerPosition> =>
  pipe(
    Arr.head(target),
    Option.filter((layer) => isLayer(layers)(layer) && Option.isSome(Arr.get(target, ONE))),
    Option.map((layer): LayerPosition => ({
      type: "layer",
      layer,
      slice: Option.filter(Arr.get(target, ONE), () => isParted(layers)(layer)),
      inner: Option.none(),
    })),
  );

const moduleHop =
  (edge: GraphEdge, target: readonly string[]) =>
  (found: Omit<Hop, "edge" | "target">): Option.Option<Finding> =>
    pipe(
      moduleTarget(found.layers, target),
      Option.flatMap((to) => direction({ ...found, edge, target: to })),
    );

const moduleFindings = (
  layout: Layout,
  edge: GraphEdge,
  target: readonly string[],
): readonly Finding[] =>
  pipe(
    layout.located(edge.from),
    Arr.flatMap(({ instance, position }) => {
      const layers = Option.fromNullishOr(instance.kind.layers);
      const source = asLayer(position);
      return pipe(
        Option.all({ layers, source }),
        Option.flatMap(moduleHop(edge, target)),
        Option.toArray,
      );
    }),
  );

const linkFindings = (layout: Layout, edge: GraphEdge, target: string): readonly Finding[] => {
  if (layout.exists(target)) {
    return [];
  }
  return [finding(edge, LINK_TARGET, `links to ${edge.specifier}, where no file is tracked.`)];
};

export const checkImports =
  (edges: readonly GraphEdge[]) =>
  (layout: Layout): readonly Finding[] =>
    pipe(
      edges,
      Arr.flatMap((edge) => {
        if (edge.target.type === "module") {
          return moduleFindings(layout, edge, edge.target.value);
        }
        if (MARKDOWN.test(edge.from)) {
          return linkFindings(layout, edge, edge.target.value);
        }
        return fileFindings(layout, edge, edge.target.value);
      }),
    );
