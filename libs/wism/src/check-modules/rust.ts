import { joinAll, segments } from "@r_masseater/path-kit";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { PUBLIC_API, WILDCARD_EXPORT } from "#/check-imports/index.ts";
import type { GraphEdge } from "#/config/index.ts";
import type { Instance, Layout } from "#/layout/index.ts";

import {
  ONE,
  TWO,
  commonLength,
  entryMessage,
  finding,
  findingIf,
  merged,
  ownedTrees,
  reach,
  sourcePath,
  stepOf,
} from "./paths.ts";
import type { Found, Owned } from "./paths.ts";

/**
 * Recognizes a Rust source file.
 * @hime5 wism.rust.rust-file
 */
const RUST_FILE = /\.rs$/u;

/**
 * File name that makes a directory a Rust module.
 * @hime5 wism.rust.module-index
 */
const MODULE_INDEX = "mod";

/**
 * Crate root files, which are the module at the top of the tree.
 * @hime5 wism.rust.roots
 */
const ROOTS: readonly string[] = ["lib", "main"];

/**
 * Directory of extra binaries, each its own crate root.
 * @hime5 wism.rust.binaries
 */
const BINARIES = "bin";

/**
 * Count of no path segments.
 * @hime5 wism.rust.zero
 */
const ZERO = 0;

/** Finds the module path a Rust file defines. */
export const moduleOf = (rest: string): Option.Option<readonly string[]> => {
  const parts = segments(Str.replace(RUST_FILE, "")(rest));
  if (Option.contains(Arr.head(parts), BINARIES) && parts.length > ONE) {
    return Option.none();
  }
  if (parts.length === ONE && Option.exists(Arr.head(parts), (part) => Arr.contains(ROOTS, part))) {
    return Option.some([]);
  }
  if (Option.contains(Arr.last(parts), MODULE_INDEX)) {
    return Option.some(Arr.dropRight(parts, ONE));
  }
  return Option.some(parts);
};

/** Finds the deepest known module an import path names. */
const longestModule = (known: ReadonlySet<string>, target: readonly string[]): readonly string[] =>
  pipe(
    Arr.range(ZERO, target.length),
    Arr.reverse,
    Arr.map((count) => Arr.take(target, count)),
    Arr.findFirst((path) => known.has(joinAll(path))),
    Option.getOrElse((): readonly string[] => []),
  );

/** Judges a Rust import that reaches into a module past its entry. */
const rustFound =
  (owned: Owned, edge: GraphEdge, to: readonly string[]) =>
  (from: readonly string[]): Found => {
    const shared = commonLength(from, to) + ONE;
    const module = `crate::${Arr.join(Arr.take(to, shared), "::")}`;
    return {
      findings: [
        ...findingIf(reach(from, to) >= TWO, () =>
          finding(edge, PUBLIC_API, entryMessage(edge, module)),
        ),
        ...findingIf(edge.wildcard, () =>
          finding(
            edge,
            WILDCARD_EXPORT,
            `re-exports everything from ${edge.specifier}. Name what the module exports.`,
          ),
        ),
      ],
      steps: Option.toArray(
        stepOf({ owned, from, to }, edge, { from: Option.none(), to: Option.none() }),
      ),
    };
  };

/** Judges a Rust import between modules of one crate. */
export const rustEdge =
  (layout: Layout, modules: (instance: Instance) => ReadonlySet<string>) =>
  (edge: GraphEdge, target: readonly string[]): Found =>
    pipe(
      ownedTrees(layout, edge.from),
      Arr.filter(({ tree }) => tree.language === "rust"),
      Arr.flatMap((owned) => {
        const to = longestModule(modules(owned.instance), target);
        return pipe(
          sourcePath(layout, owned)(edge.from),
          Option.flatMap(moduleOf),
          Option.map(rustFound(owned, edge, to)),
          Option.toArray,
        );
      }),
      merged,
    );

/** Lists the modules each crate defines. */
export const modulesBy = (layout: Layout): ((instance: Instance) => ReadonlySet<string>) => {
  const byInstance = new Map<Instance, Set<string>>();
  const known = pipe(
    layout.files,
    Arr.filter(Str.endsWith(".rs")),
    Arr.flatMap((file) =>
      pipe(
        ownedTrees(layout, file),
        Arr.flatMap((owned) =>
          pipe(
            sourcePath(layout, owned)(file),
            Option.flatMap(moduleOf),
            Option.map((module) => ({ instance: owned.instance, module: joinAll(module) })),
            Option.toArray,
          ),
        ),
      ),
    ),
  );
  for (const { instance, module } of known) {
    byInstance.getOrInsertComputed(instance, () => new Set()).add(module);
  }
  return (instance) => byInstance.get(instance) ?? new Set<string>();
};
