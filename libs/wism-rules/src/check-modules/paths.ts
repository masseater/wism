import { below, joinAll } from "@r_masseater/quinvaro";
import type { defineRule } from "@r_masseater/wism";
import { Array as Arr, Boolean as Bool, Option, String as Str, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import type { Kind, Tree } from "#/kind/index.ts";
import type { Instance, Layout } from "#/layout/index.ts";

import type { Step } from "./cycles.ts";

type GraphEdge = Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["edges"][number];

/** @hime5 wism.paths.one */
export const ONE = 1;

/** @hime5 wism.paths.two */
export const TWO = 2;

/** @hime5 wism.paths.owned */
export interface Owned {
  readonly instance: Instance;
  readonly tree: Tree;
}

/** @hime5 wism.paths.hop */
export interface Hop {
  readonly owned: Owned;
  readonly from: readonly string[];
  readonly to: readonly string[];
}

/** @hime5 wism.paths.leaf */
export interface Leaf {
  readonly from: Option.Option<string>;
  readonly to: Option.Option<string>;
}

/** @hime5 wism.paths.found */
export interface Found {
  readonly findings: readonly Finding[];
  readonly steps: readonly Step[];
}

/** @hime5 wism.paths.nothing */
export const NOTHING: Found = { findings: [], steps: [] };

export const finding = (edge: GraphEdge, rule: string, message: string): Finding => ({
  path: edge.from,
  line: edge.line,
  column: edge.column,
  rule,
  message,
});

export const findingIf = (when: boolean, made: () => Finding): readonly Finding[] =>
  Bool.match(when, {
    onTrue: () => [made()],
    onFalse: (): readonly Finding[] => [],
  });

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

const treeOf = (kind: Kind): Option.Option<Tree> => Option.fromNullishOr(kind.tree);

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

export const sourcePath =
  (layout: Layout, { instance, tree }: Owned) =>
  (path: string): Option.Option<string> =>
    pipe(layout.inner(instance)(path), Option.flatMap(below(tree.dir)));

export const placeOf = ({ instance, tree }: Owned, parts: readonly string[]): string =>
  joinAll(Arr.filter([instance.dir, tree.dir, ...parts], Str.isNonEmpty));

export const commonLength = (left: readonly string[], right: readonly string[]): number =>
  pipe(
    Arr.zip(left, right),
    Arr.findFirstIndex(([first, second]) => first !== second),
    Option.getOrElse(() => Math.min(left.length, right.length)),
  );

export const reach = (from: readonly string[], to: readonly string[]): number =>
  to.length - commonLength(from, to);

export const entryMessage = (edge: GraphEdge, module: string): string =>
  `reaches into ${module} past its entry file (${edge.specifier}). Import the module's entry file instead and export what other modules use from there.`;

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
