/** @hime5 wism.kind-types.placement */
export interface Placement {
  readonly files: readonly string[];
  readonly allow: readonly string[];
  readonly message?: string;
}

/** @hime5 wism.kind-types.markers */
export const MARKERS = { typescript: "package.json", rust: "Cargo.toml" } as const;

export type Language = keyof typeof MARKERS;

/** @hime5 wism.kind-types.tree */
export interface Tree {
  readonly dir: string;
  readonly files: readonly string[];
  readonly entries: readonly string[];
  readonly language: Language;
  readonly layerNames: readonly string[];
}

/** @hime5 wism.kind-types.kind */
export interface Kind {
  readonly name: string;
  readonly marker: string;
  readonly paths?: readonly string[];
  readonly placements?: readonly Placement[];
  readonly tree?: Tree;
}
