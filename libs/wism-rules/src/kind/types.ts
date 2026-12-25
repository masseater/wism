import { Schema } from "effect";

/** @hime5 wism.kind-types.texts */
const Texts = Schema.Array(Schema.String);

/** @hime5 wism.kind-types.placement-schema */
const PlacementSchema = Schema.Struct({
  files: Texts,
  allow: Texts,
  message: Schema.optionalKey(Schema.String),
});

export type Placement = typeof PlacementSchema.Type;

/** @hime5 wism.kind-types.markers */
export const MARKERS = { typescript: "package.json", rust: "Cargo.toml" } as const;

export type Language = keyof typeof MARKERS;

/** @hime5 wism.kind-types.tree-schema */
const TreeSchema = Schema.Struct({
  dir: Schema.String,
  files: Texts,
  entries: Texts,
  language: Schema.Literals(["typescript", "rust"]),
  layerNames: Texts,
});

export type Tree = typeof TreeSchema.Type;

/** @hime5 wism.kind-types.kind-schema */
export const KindSchema = Schema.Struct({
  name: Schema.String,
  marker: Schema.String,
  paths: Schema.optionalKey(Texts),
  placements: PlacementSchema.pipe(Schema.Array, Schema.optionalKey),
  tree: Schema.optionalKey(TreeSchema),
});

export type Kind = typeof KindSchema.Type;
