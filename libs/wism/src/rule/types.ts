import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { Effect } from "effect";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

/** @hime5 wism.types.import-target */
export type ImportTarget =
  | { readonly type: "file"; readonly value: string }
  | { readonly type: "module"; readonly value: readonly string[]; readonly file?: string };

/** @hime5 wism.types.graph-edge */
export interface GraphEdge {
  readonly from: string;
  readonly specifier: string;
  readonly target: ImportTarget;
  readonly line: number;
  readonly column: number;
  readonly wildcard: boolean;
}

/** @hime5 wism.types.report */
export interface Report {
  readonly message: string;
  readonly path: string;
  readonly line?: number;
  readonly column?: number;
  readonly fix?: { readonly start: number; readonly end: number; readonly text: string };
}

/** @hime5 wism.types.rule-context */
export interface RuleContext {
  readonly root: string;
  readonly files: readonly string[];
  readonly edges: readonly GraphEdge[];
  readonly modules: Readonly<Record<string, readonly string[]>>;
  readonly options: Readonly<Record<string, unknown>>;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly report: (report: Report) => void;
}

/** @hime5 wism.types.rule */
export interface Rule extends RuleMeta {
  readonly check: (context: RuleContext) => void | Effect.Effect<void>;
}
