/** Which files may sit where, with the message shown when one sits elsewhere. */
export interface Placement {
  readonly files: readonly string[];
  readonly allow: readonly string[];
  readonly message?: string;
}

/** Which layers have a limit on files per directory, the limit and what does not count. */
export interface Crowded {
  readonly layers: readonly string[];
  readonly most: number;
  readonly ignored: readonly string[];
}

/**
 * How a layered layout is arranged: its directory, layer order and which layers are sliced or
 * segmented.
 */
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

/**
 * Manifest file that marks a workspace of each language.
 * @hime5 wism.kind-types.markers
 */
export const MARKERS = { typescript: "package.json", rust: "Cargo.toml" } as const;

/** A language a layout can be checked for. */
export type Language = keyof typeof MARKERS;

/** How a module tree is arranged: its directory, files, entries and forbidden layer names. */
export interface Tree {
  readonly dir: string;
  readonly files: readonly string[];
  readonly entries: readonly string[];
  readonly language: Language;
  readonly layerNames: readonly string[];
}

/** A kind of directory with the layout rules that apply inside it. */
export interface Kind {
  readonly name: string;
  readonly marker: string;
  readonly paths?: readonly string[];
  readonly placements?: readonly Placement[];
  readonly layers?: Layers;
  readonly tree?: Tree;
}
