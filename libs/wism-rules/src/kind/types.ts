import { PACKAGE_JSON_FILE, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { segments } from "@r_masseater/quinvaro";
import { Array as Arr, Schema, String as Str, Struct, pipe } from "effect";

/** @hime5 wism-rules.kind-types.markers */
export const MARKERS = { typescript: PACKAGE_JSON_FILE, rust: "Cargo.toml" } as const;

export type Language = keyof typeof MARKERS;

/** @hime5 wism-rules.kind-types.source-extensions */
export const SOURCE_EXTENSIONS: Readonly<Record<Language, readonly string[]>> = {
  typescript: SCRIPT_EXTENSIONS,
  rust: [".rs"],
};

/** @hime5 wism-rules.kind-types.config-files */
export const CONFIG_FILES = "*.config.{ts,mts,js,mjs}";

const isNegated = Str.startsWith("!");

const selectsNothing = (globs: readonly string[]): boolean =>
  Arr.isReadonlyArrayNonEmpty(globs) &&
  pipe(
    globs,
    Arr.every((glob) => isNegated(glob)),
  );

/** @hime5 wism-rules.kind-types.globs */
const Globs = Schema.Array(Schema.String).check(
  Schema.makeFilter((globs) => !selectsNothing(globs), {
    expected: "a glob that does not start with !, beside those that do",
  }),
);

/** @hime5 wism-rules.kind-types.placement-schema */
const PlacementSchema = Schema.Struct({
  files: Globs,
  allow: Globs,
  message: Schema.optionalKey(Schema.String),
});

export type Placement = typeof PlacementSchema.Type;

/** @hime5 wism-rules.kind-types.unnamed */
const UNNAMED: readonly string[] = ["", ".", ".."];

const namesDirectories = (dir: string): boolean =>
  Str.isEmpty(dir) ||
  pipe(
    segments(dir),
    Arr.every((name) => !Arr.contains(UNNAMED, name)),
  );

/** @hime5 wism-rules.kind-types.tree-schema */
const TreeSchema = Schema.Struct({
  language: Schema.Literals(Struct.keys(MARKERS)),
  dir: Schema.String.check(
    Schema.makeFilter(namesDirectories, {
      expected:
        'a path such as "src" below the directory of the kind, without "." or a slash at its ends',
    }),
  ),
});

/** @hime5 wism-rules.kind-types.kind-schema */
export const KindSchema = Schema.Struct({
  name: Schema.String,
  marker: Schema.String,
  paths: Schema.optionalKey(Globs),
  placements: PlacementSchema.pipe(Schema.Array, Schema.optionalKey),
  tree: Schema.optionalKey(TreeSchema),
});

export type Kind = typeof KindSchema.Type;
