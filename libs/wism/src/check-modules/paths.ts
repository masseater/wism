import { below, joinAll } from "@r_masseater/path-kit";
import { Array as Arr, Boolean as Bool, Option, String as Str, pipe } from "effect";

import type { GraphEdge } from "#/config/index.ts";
import type { Finding } from "#/finding.ts";
import type { Kind, Tree } from "#/kind/index.ts";
import type { Instance, Layout } from "#/layout/index.ts";

import type { Step } from "./cycles.ts";

/**
 * One path segment.
 * @hime5 wism.paths.one
 */
export const ONE = 1;

/**
 * Two path segments.
 * @hime5 wism.paths.two
 */
export const TWO = 2;

/** A file's directory of a kind together with its module tree. */
export interface Owned {
  readonly instance: Instance;
  readonly tree: Tree;
}

/** An import between two places of one module tree, by their directories. */
export interface Hop {
  readonly owned: Owned;
  readonly from: readonly string[];
  readonly to: readonly string[];
}

/** The modules an import starts from and lands in, when the import names files inside them. */
export interface Leaf {
  readonly from: Option.Option<string>;
  readonly to: Option.Option<string>;
}

/** Findings and module steps gathered from imports. */
export interface Found {
  readonly findings: readonly Finding[];
  readonly steps: readonly Step[];
}

/**
 * Result of an import that breaks no rule and adds no step.
 * @hime5 wism.paths.nothing
 */
export const NOTHING: Found = { findings: [], steps: [] };

/** Builds a finding about one import. */
export const finding = (edge: GraphEdge, rule: string, message: string): Finding => ({
  path: edge.from,
  line: edge.line,
  column: edge.column,
  rule,
  message,
});

/** Builds a finding only when a condition holds. */
export const findingIf = (when: boolean, made: () => Finding): readonly Finding[] =>
  Bool.match(when, {
    onTrue: () => [made()],
    onFalse: (): readonly Finding[] => [],
  });

/** Combines the findings and steps of several imports. */
export const merged = (found: readonly Found[]): Found => ({
  findings: pipe(
    found,
    Arr.flatMap(({ findings }) => findings),
  ),
  steps: pipe(
    found,
    Arr.flatMap(({ steps }) => steps),
  ),
});

/** Reads the module tree settings of a kind. */
const treeOf = (kind: Kind): Option.Option<Tree> => Option.fromNullishOr(kind.tree);

/** Lists the module trees a file belongs to. */
export const ownedTrees = (layout: Layout, path: string): readonly Owned[] =>
  pipe(
    layout.owners(path),
    Arr.flatMap((instance) =>
      pipe(
        treeOf(instance.kind),
        Option.map((tree) => ({ instance, tree })),
        Option.toArray,
      ),
    ),
  );

/** Reads a path relative to the source directory of its module tree. */
export const sourcePath =
  (layout: Layout, { instance, tree }: Owned) =>
  (path: string): Option.Option<string> =>
    pipe(layout.inner(instance)(path), Option.flatMap(below(tree.dir)));

/** Writes the repository path of a place inside a module tree. */
export const placeOf = ({ instance, tree }: Owned, parts: readonly string[]): string =>
  joinAll(Arr.filter([instance.dir, tree.dir, ...parts], Str.isNonEmpty));

/** Counts the leading directories two paths share. */
export const commonLength = (left: readonly string[], right: readonly string[]): number =>
  pipe(
    Arr.zip(left, right),
    Arr.findFirstIndex(([first, second]) => first !== second),
    Option.getOrElse(() => Math.min(left.length, right.length)),
  );

/** Counts how many directories an import descends into past the shared part. */
export const reach = (from: readonly string[], to: readonly string[]): number =>
  to.length - commonLength(from, to);

/** Explains that an import must go through a module's entry file. */
export const entryMessage = (edge: GraphEdge, module: string): string =>
  `reaches into ${module} past its entry file (${edge.specifier}). Import the module's entry file instead and export what other modules use from there.`;

/** Records the step between the two modules an import connects, for finding cycles. */
export const stepOf = (
  { owned, from, to }: Hop,
  edge: GraphEdge,
  leaf: Leaf,
): Option.Option<Step> => {
  const shared = commonLength(from, to);
  const node = (path: readonly string[], own: Option.Option<string>): Option.Option<string> =>
    pipe(
      Arr.get(path, shared),
      Option.orElse(() => own),
    );
  return pipe(
    Option.all({ source: node(from, leaf.from), target: node(to, leaf.to) }),
    Option.filter(({ source, target }) => source !== target),
    Option.map(({ source, target }) => ({
      group: placeOf(owned, Arr.take(from, shared)),
      source,
      target,
      edge,
    })),
  );
};
