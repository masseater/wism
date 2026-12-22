import { joinAll, segments } from "@r_masseater/quinvaro";
import type { defineRule } from "@r_masseater/wism";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { PUBLIC_API, WILDCARD_EXPORT } from "#/check-imports/index.ts";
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

type GraphEdge = Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["edges"][number];

/** @hime5 wism.rust.rust-file */
const RUST_FILE = ".rs";

/** @hime5 wism.rust.module-index */
const MODULE_INDEX = "mod";

/** @hime5 wism.rust.roots */
const ROOTS: readonly string[] = ["lib", "main"];

/** @hime5 wism.rust.binaries */
const BINARIES = "bin";

/** @hime5 wism.rust.zero */
const ZERO = 0;

const stripRustExtension = (rest: string): string => {
  if (Str.endsWith(RUST_FILE)(rest)) {
    return Str.slice(ZERO, rest.length - RUST_FILE.length)(rest);
  }
  return rest;
};

export const moduleOf = (rest: string): Option.Option<readonly string[]> => {
  const withoutExtension = stripRustExtension(rest);
  const parts = segments(withoutExtension);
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

const longestModule = (known: ReadonlySet<string>, target: readonly string[]): readonly string[] =>
  pipe(
    Arr.range(ZERO, target.length),
    Arr.reverse,
    Arr.map((count) => Arr.take(target, count)),
    Arr.findFirst((path) => known.has(joinAll(path))),
    Option.getOrElse((): readonly string[] => []),
  );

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
