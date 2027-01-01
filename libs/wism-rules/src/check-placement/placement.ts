import { below, hasExtension, join, segments } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import { CONFIG_FILES, SOURCE_EXTENSIONS } from "#/kind/index.ts";
import type { Layout } from "#/layout/index.ts";

/** @hime5 wism-rules.placement.layers */
const LAYERS: readonly string[] = [
  "app",
  "processes",
  "pages",
  "widgets",
  "features",
  "entities",
  "shared",
  "utils",
  "types",
  "helpers",
  "lib",
  "model",
];

/** @hime5 wism-rules.placement.outside-kinds */
const OUTSIDE_KINDS =
  "is covered by no placement of a kind and by no module tree of its language, so nothing checks where it sits or what it imports. Move it into a directory that a kind covers, or add a kind for its directory.";

/** @hime5 wism-rules.placement.verdict */
interface Verdict {
  readonly isAllowed: boolean;
  readonly message: string;
}

const verdictsOn =
  (layout: Layout) =>
  (file: string): readonly Verdict[] =>
    pipe(
      layout.kindDirectoriesOf(file),
      Arr.flatMap(({ dir, placements }) =>
        pipe(
          Option.toArray(below(dir)(file)),
          Arr.flatMap((inner) =>
            pipe(
              placements,
              Arr.filter(({ covers }) => covers(inner)),
              Arr.map(({ allows, message }) => ({ isAllowed: allows(inner), message })),
            ),
          ),
        ),
      ),
    );

const layersAround =
  (layout: Layout) =>
  (file: string): readonly string[] =>
    pipe(
      layout.treesOf(file),
      Arr.flatMap(({ root }) =>
        pipe(
          Option.toArray(below(root)(file)),
          Arr.map(segments),
          Arr.filter(
            ([first, ...inside]) =>
              Arr.contains(LAYERS, first) && Arr.isReadonlyArrayNonEmpty(inside),
          ),
          Arr.map(([layer]) => join(root)(layer)),
        ),
      ),
    );

/** @hime5 wism-rules.placement.source-languages */
const SOURCE_LANGUAGES = pipe(SOURCE_EXTENSIONS, Rec.map(hasExtension), Rec.toEntries);

const isRootConfig = matcher([CONFIG_FILES]);

const isOutside =
  (layout: Layout) =>
  (file: string): boolean =>
    !isRootConfig(file) &&
    pipe(
      SOURCE_LANGUAGES,
      Arr.some(
        ([language, isSource]) =>
          isSource(file) && Arr.isReadonlyArrayEmpty(layout.treesIn[language](file)),
      ),
    );

export const checkPlacement = (
  layout: Layout,
): Readonly<Record<"placement" | "layered-tree" | "outside-kinds", readonly Finding[]>> => {
  const judged = pipe(
    layout.files,
    Arr.map((file) => ({ file, verdicts: verdictsOn(layout)(file) })),
  );
  return {
    placement: pipe(
      judged,
      Arr.flatMap(({ file, verdicts }) =>
        pipe(
          verdicts,
          Arr.filter(({ isAllowed }) => !isAllowed),
          Arr.map(({ message }) => ({ file, message })),
        ),
      ),
    ),
    "layered-tree": pipe(
      layout.files,
      Arr.flatMap((file) =>
        pipe(
          layersAround(layout)(file),
          Arr.map((layer) => ({
            file,
            message: `sits in ${layer}, which is named after a layer or a role. Move each module in it up to a directory of its own, named after what it does.`,
          })),
        ),
      ),
    ),
    "outside-kinds": pipe(
      judged,
      Arr.filter(({ verdicts }) => Arr.isReadonlyArrayEmpty(verdicts)),
      Arr.map(({ file }) => ({ file, message: OUTSIDE_KINDS })),
      Arr.filter(({ file }) => isOutside(layout)(file)),
    ),
  };
};
