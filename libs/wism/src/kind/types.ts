export interface Placement {
  readonly files: readonly string[];
  readonly allow: readonly string[];
  readonly message?: string;
}

export interface Crowded {
  readonly layers: readonly string[];
  readonly most: number;
  readonly ignored: readonly string[];
}

export interface Layers {
  readonly dir: string;
  readonly files: readonly string[];
  readonly order: readonly string[];
  readonly sliced?: readonly string[];
  readonly segmented?: readonly string[];
  readonly loose?: readonly string[];
  readonly entries?: readonly string[];
  readonly open?: readonly string[];
  readonly moduleFiles?: boolean;
  readonly crowded?: Crowded;
}

/** @hime5 wism.kind-types.markers Manifest file that marks a workspace of each language. */
export const MARKERS = { typescript: "package.json", rust: "Cargo.toml" } as const;

export type Language = keyof typeof MARKERS;

export interface Tree {
  readonly dir: string;
  readonly files: readonly string[];
  readonly entries: readonly string[];
  readonly language: Language;
  readonly layerNames: readonly string[];
}

export interface Kind {
  readonly name: string;
  readonly marker: string;
  readonly paths?: readonly string[];
  readonly placements?: readonly Placement[];
  readonly layers?: Layers;
  readonly tree?: Tree;
}
