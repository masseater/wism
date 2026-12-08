import type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

export type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

/** @hime5 wism.types.import-target */
export type ImportTarget =
  | { readonly type: "file"; readonly value: string }
  | { readonly type: "module"; readonly value: readonly string[] };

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
}

/** @hime5 wism.types.rule-context */
export interface RuleContext {
  readonly root: string;
  readonly files: readonly string[];
  readonly edges: readonly GraphEdge[];
  readonly options: RuleOptions;
  readonly report: (report: Report) => void;
}

/** @hime5 wism.types.rule */
export interface Rule {
  readonly meta: { readonly description: string };
  readonly check: (context: RuleContext) => void;
}

/** @hime5 wism.types.plugin */
export interface Plugin {
  readonly rules?: Readonly<Record<string, Rule>>;
}

/** @hime5 wism.types.wism-config */
export interface WismConfig {
  readonly plugins?: Readonly<Record<string, Plugin>>;
  readonly rules?: Readonly<Record<string, RuleEntry>>;
  readonly ignores?: readonly string[];
}

/** @hime5 wism.types.diagnostic */
export interface Diagnostic {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
  readonly severity: Exclude<Severity, "off">;
}
