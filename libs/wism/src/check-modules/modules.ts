import { baseName, matcher, segments } from "@r_masseater/path-kit";
import { Array as Arr, Option, pipe } from "effect";

import { PUBLIC_API, WILDCARD_EXPORT } from "#/check-imports/index.ts";
import type { GraphEdge } from "#/config/index.ts";
import type { Finding } from "#/finding.ts";
import type { Layout } from "#/layout/index.ts";

import { cycleFindings } from "./cycles.ts";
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
  placeOf,
  reach,
  sourcePath,
  stepOf,
} from "./paths.ts";
import type { Found, Owned } from "./paths.ts";
import { modulesBy, rustEdge } from "./rust.ts";

/**
 * Recognizes a Markdown document, whose links are not module imports.
 * @hime5 wism.modules.markdown
 */
const MARKDOWN = /\.md$/iu;

/** Lists the directories of a path within its tree. */
const dirsOf = (rest: string): readonly string[] => Arr.dropRight(segments(rest), ONE);

/** One import inside a module tree, with what is needed to judge it. */
interface ScriptHop {
  readonly owned: Owned;
  readonly edge: GraphEdge;
  readonly fromRest: Option.Option<string>;
  readonly entry: (name: string) => boolean;
}

/** Judges an import inside a module tree: whether it reaches into a module past its entry. */
const scriptFound =
  ({ owned, edge, fromRest, entry }: ScriptHop) =>
  (rest: string): Found => {
    const from = Option.match(fromRest, { onNone: () => [], onSome: dirsOf });
    const to = dirsOf(rest);
    const depth = reach(from, to);
    const name = baseName(rest);
    const leafOf = (file: string): Option.Option<string> =>
      Option.liftPredicate(baseName(file), (base) => !entry(base));
    const inTree = Option.isSome(fromRest);
    const shared = commonLength(from, to) + ONE;
    const module = placeOf(owned, Arr.take(to, shared));
    return {
      findings: [
        ...findingIf(depth >= TWO || (depth === ONE && !entry(name)), () =>
          finding(edge, PUBLIC_API, entryMessage(edge, module)),
        ),
        ...findingIf(edge.wildcard && inTree && entry(baseName(edge.from)), () =>
          finding(
            edge,
            WILDCARD_EXPORT,
            `re-exports everything from ${edge.specifier}. Name what the entry file exports.`,
          ),
        ),
      ],
      steps: pipe(
        Option.liftPredicate(fromRest, Option.isSome),
        Option.flatMap(() =>
          stepOf({ owned, from, to }, edge, { from: leafOf(edge.from), to: leafOf(name) }),
        ),
        Option.toArray,
      ),
    };
  };

/** Judges an import between files of one TypeScript module tree. */
const scriptEdge = (layout: Layout, edge: GraphEdge, target: string): Found =>
  pipe(
    ownedTrees(layout, edge.from),
    Arr.filter(
      ({ instance, tree }) =>
        tree.language === "typescript" && Arr.contains(layout.owners(target), instance),
    ),
    Arr.map((owned): Found => {
      const inSource = sourcePath(layout, owned);
      const hop = {
        owned,
        edge,
        fromRest: inSource(edge.from),
        entry: matcher(owned.tree.entries),
      };
      return inSource(target).pipe(
        Option.filter(matcher(owned.tree.files)),
        Option.match({ onNone: () => NOTHING, onSome: scriptFound(hop) }),
      );
    }),
    merged,
  );

/** Checks imports inside module trees and finds cycles between modules. */
export const checkModules =
  (edges: readonly GraphEdge[]) =>
  (layout: Layout): readonly Finding[] => {
    const rust = rustEdge(layout, modulesBy(layout));
    const tracked = new Set(layout.files);
    const found = pipe(
      edges,
      Arr.map((edge): Found => {
        if (edge.target.type === "module") {
          return rust(edge, edge.target.value);
        }
        if (MARKDOWN.test(edge.from) || !tracked.has(edge.target.value)) {
          return NOTHING;
        }
        return scriptEdge(layout, edge, edge.target.value);
      }),
      merged,
    );
    return [...found.findings, ...cycleFindings(found.steps)];
  };
