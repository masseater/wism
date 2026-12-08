import { baseName, below } from "@r_masseater/path-kit";
import { Array as Arr, Equal, Option, pipe } from "effect";

import type { GraphEdge } from "#/config/index.ts";
import type { Finding } from "#/finding.ts";
import { isLayer, isParted, isSliced } from "#/kind/index.ts";
import type { Layers } from "#/kind/index.ts";
import { asLayer } from "#/layout/index.ts";
import type { Instance, LayerPosition, Layout, Located } from "#/layout/index.ts";

/**
 * Rule that a layer uses only the layers below it.
 * @hime5 wism.imports.layer-import
 */
export const LAYER_IMPORT = "layer-import";

/**
 * Rule that slices of one layer do not use each other.
 * @hime5 wism.imports.cross-slice
 */
export const CROSS_SLICE = "cross-slice";

/**
 * Rule that code outside a slice imports only its entry.
 * @hime5 wism.imports.public-api
 */
export const PUBLIC_API = "public-api";

/**
 * Rule against entries that re-export everything from a module.
 * @hime5 wism.imports.wildcard-export
 */
export const WILDCARD_EXPORT = "wildcard-export";

/**
 * Rule that a document link points at a tracked file.
 * @hime5 wism.imports.link-target
 */
export const LINK_TARGET = "link-target";

/**
 * Recognizes a Markdown document, whose links are checked.
 * @hime5 wism.imports.markdown
 */
const MARKDOWN = /\.md$/iu;

/**
 * Index of the module name after its layer in an import path.
 * @hime5 wism.imports.one
 */
const ONE = 1;

/** One import between two places in a layered layout. */
interface Hop {
  readonly layers: Layers;
  readonly edge: GraphEdge;
  readonly source: LayerPosition;
  readonly target: LayerPosition;
}

/** Where an import starts and the file it reaches, within one layout instance. */
interface Reach {
  readonly instance: Instance;
  readonly from: LayerPosition;
  readonly target: string;
}

/** Builds a finding about one import. */
const finding = (edge: GraphEdge, rule: string, message: string): Finding => ({
  path: edge.from,
  line: edge.line,
  column: edge.column,
  rule,
  message,
});

/** Tells whether an import reaches into another slice of a sliced layer. */
const otherSlice = ({ layers, source, target }: Omit<Hop, "edge">): boolean =>
  isSliced(layers)(target.layer) &&
  pipe(
    Option.all([source.slice, target.slice]),
    Option.exists(([from, to]) => from !== to),
  );

/** Finds the position of a layer in the layer order. */
const indexIn = (layers: Layers, layer: string): Option.Option<number> =>
  Arr.findFirstIndex(layers.order, (name) => name === layer);

/** Builds the finding for an import that goes up the layers. */
const upward = ({ layers, edge, source, target }: Hop): Finding =>
  finding(
    edge,
    LAYER_IMPORT,
    `uses the ${target.layer} layer from the ${source.layer} layer (${edge.specifier}). A layer may only use the layers below it: ${Arr.join(layers.order, ", ")}.`,
  );

/** Builds the finding for an import between slices of one layer. */
const sideways = ({ edge, source, target }: Hop): Finding =>
  finding(
    edge,
    CROSS_SLICE,
    `uses the ${target.layer} slice ${Option.getOrElse(target.slice, () => "")} from the slice ${Option.getOrElse(source.slice, () => "")} (${edge.specifier}). Slices of one layer must not use each other; move what they share down a layer.`,
  );

/** Reports an import that goes up the layers or sideways between slices. */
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

/** Reports an entry that re-exports everything from a module. */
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

/** Reads the path of an import target below its layer directory. */
const restOf = (layout: Layout, layers: Layers, { instance, target }: Reach): string =>
  pipe(
    layout.inner(instance)(target),
    Option.flatMap(below(layers.dir)),
    Option.getOrElse(() => ""),
  );

/** Tells whether an import reaches past a slice's entry into its internals. */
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

/** The layers and position an import lands on. */
interface Target {
  readonly layers: Layers;
  readonly to: LayerPosition;
}

/** Places the file an import reaches in its layout. */
const targetOf = (layout: Layout, { instance, target }: Reach): Option.Option<Target> => {
  const layers = Option.fromNullishOr(instance.kind.layers);
  const to = asLayer(layout.locate(instance)(target));
  return Option.all({ layers, to });
};

/** Names the slice an import reaches, with its layer. */
const sliceName = ({ to }: Target): Option.Option<string> =>
  pipe(
    to.slice,
    Option.map((slice) => `${to.layer}/${slice}`),
  );

/** Reports an import that skips a slice's entry. */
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

/** Reports what is wrong with an import between files of one layout. */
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

/** Reports what is wrong with an import of a file. */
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

/** Places an import through a path alias in the layer it names. */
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

/** Reports an import through a path alias that breaks the layer order. */
const moduleHop =
  (edge: GraphEdge, target: readonly string[]) =>
  (found: Omit<Hop, "edge" | "target">): Option.Option<Finding> =>
    pipe(
      moduleTarget(found.layers, target),
      Option.flatMap((to) => direction({ ...found, edge, target: to })),
    );

/** Reports what is wrong with an import through a path alias. */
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

/** Reports a document link to a file that does not exist. */
const linkFindings = (layout: Layout, edge: GraphEdge, target: string): readonly Finding[] => {
  if (layout.exists(target)) {
    return [];
  }
  return [finding(edge, LINK_TARGET, `links to ${edge.specifier}, where no file is tracked.`)];
};

/** Checks every import and link of the repository against its layouts. */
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
