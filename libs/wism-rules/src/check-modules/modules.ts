import { baseName, segments } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import type { defineRule } from "@r_masseater/wism";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { PUBLIC_API, WILDCARD_EXPORT } from "#/check-imports/index.ts";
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
import { rustEdge } from "./rust.ts";

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["check"]>[0];

type GraphEdge = RuleContext["edges"][number];

type Graph = Pick<RuleContext, "edges" | "modules">;

/** @hime5 wism.modules.markdown */
const MARKDOWN = ".md";

type Matcher = ReturnType<typeof matcher>;

/** @hime5 wism.modules.globs */
interface Globs {
  readonly files: Matcher;
  readonly entries: Matcher;
}

/** @hime5 wism.modules.compiled */
const COMPILED = new WeakMap<Owned["tree"], Globs>();

const globsOf = (tree: Owned["tree"]): Globs =>
  COMPILED.getOrInsertComputed(tree, ({ files, entries }) => ({
    files: matcher(files),
    entries: matcher(entries),
  }));

const dirsOf = (rest: string): readonly string[] => Arr.dropRight(segments(rest), ONE);

/** @hime5 wism.modules.script-hop */
interface ScriptHop {
  readonly owned: Owned;
  readonly edge: GraphEdge;
  readonly fromRest: Option.Option<string>;
  readonly entry: Matcher;
}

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

const scriptEdge = (layout: Layout, edge: GraphEdge, target: string): Found =>
  pipe(
    ownedTrees(layout, edge.from),
    Arr.filter(
      ({ instance, tree }) =>
        tree.language === "typescript" && Arr.contains(layout.owners(target), instance),
    ),
    Arr.map((owned): Found => {
      const inSource = sourcePath(layout, owned);
      const { files, entries } = globsOf(owned.tree);
      const hop = { owned, edge, fromRest: inSource(edge.from), entry: entries };
      return inSource(target).pipe(
        Option.filter(files),
        Option.match({ onNone: () => NOTHING, onSome: scriptFound(hop) }),
      );
    }),
    merged,
  );

export const checkModules =
  ({ edges, modules }: Graph) =>
  (layout: Layout): readonly Finding[] => {
    const rust = rustEdge(layout, modules);
    const tracked = new Set(layout.files);
    const found = pipe(
      edges,
      Arr.map((edge): Found => {
        if (edge.target.type === "module") {
          return Option.match(Option.fromUndefinedOr(edge.target.file), {
            onNone: () => NOTHING,
            onSome: (file) => rust(edge, file),
          });
        }
        if (Str.endsWith(MARKDOWN)(Str.toLowerCase(edge.from)) || !tracked.has(edge.target.value)) {
          return NOTHING;
        }
        return scriptEdge(layout, edge, edge.target.value);
      }),
      merged,
    );
    return [...found.findings, ...cycleFindings(found.steps)];
  };
