import { PACKAGE_JSON_FILE, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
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

/** @hime5 wism-rules.kind-types.globs */
const Globs = Schema.Array(Schema.String).check(
  Schema.makeFilter((globs) => !pipe(globs, Arr.some(Str.startsWith("!"))), {
    expected: 'globs that name what belongs to the kind, without one that starts with "!"',
  }),
);

/** @hime5 wism-rules.kind-types.every-file */
const EVERY_FILE: readonly string[] = ["**", "**/*"];

const allowsEverything = ({
  files,
  allow,
}: Readonly<Record<"files" | "allow", readonly string[]>>): boolean => {
  const isAllowed = (glob: string): boolean => Arr.contains(allow, glob);
  return pipe(EVERY_FILE, Arr.some(isAllowed)) || pipe(files, Arr.every(isAllowed));
};

/** @hime5 wism-rules.kind-types.placement-schema */
const PlacementSchema = Schema.Struct({
  files: Globs,
  allow: Globs,
  message: Schema.optionalKey(Schema.String),
}).check(
  Schema.makeFilter((placement) => !allowsEverything(placement), {
    expected: 'an allow list without "**" and "**/*" that does not repeat every glob of files',
  }),
);

export type Placement = typeof PlacementSchema.Type;

/** @hime5 wism-rules.kind-types.source */
export const SOURCE = "src";

/** @hime5 wism-rules.kind-types.tree-schema */
const TreeSchema = Schema.Struct({
  language: Schema.Literals(Struct.keys(MARKERS)),
  dir: Schema.Literals([SOURCE, ""]),
});

export type TreeDirectory = (typeof TreeSchema.Type)["dir"];

/** @hime5 wism-rules.kind-types.kind-schema */
export const KindSchema = Schema.Struct({
  name: Schema.String,
  marker: Schema.String,
  paths: Schema.optionalKey(Globs),
  placements: PlacementSchema.pipe(Schema.Array, Schema.optionalKey),
  tree: Schema.optionalKey(TreeSchema),
});

export type Kind = typeof KindSchema.Type;
