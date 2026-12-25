import type { defineRule } from "@r_masseater/wism";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { PUBLIC_API, WILDCARD_EXPORT } from "#/check-imports/index.ts";
import type { Layout } from "#/layout/index.ts";

import {
  NOTHING,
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
import type { Found, Hop } from "./paths.ts";

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["check"]>[0];

type GraphEdge = RuleContext["edges"][number];

/** @hime5 wism.rust.binaries */
const BINARIES = "bin/";

const rustFound =
  (edge: GraphEdge) =>
  (hop: Hop): Found => {
    const { from, to } = hop;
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
      steps: Option.toArray(stepOf(hop, edge, { from: Option.none(), to: Option.none() })),
    };
  };

export const rustEdge =
  (layout: Layout, modules: RuleContext["modules"]) =>
  (edge: GraphEdge, file: string): Found =>
    pipe(
      ownedTrees(layout, edge.from),
      Arr.filter(
        ({ instance, tree }) =>
          tree.language === "rust" && Arr.contains(layout.owners(file), instance),
      ),
      Arr.map((owned) => {
        const moduleOf = (path: string): Option.Option<readonly string[]> =>
          pipe(
            sourcePath(layout, owned)(path),
            Option.filter((rest) => !Str.startsWith(BINARIES)(rest)),
            Option.flatMap(() => Option.fromUndefinedOr(modules[path])),
          );
        return pipe(
          Option.all({ from: moduleOf(edge.from), to: moduleOf(file) }),
          Option.map(({ from, to }) => rustFound(edge)({ owned, from, to })),
          Option.getOrElse(() => NOTHING),
        );
      }),
      merged,
    );
