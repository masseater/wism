import type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

export type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

/** What an import points at: a file, or a module named by a path alias. */
export type ImportTarget =
  | { readonly type: "file"; readonly value: string }
  | { readonly type: "module"; readonly value: readonly string[] };

/** One import or link from a file, with where it is written. */
export interface GraphEdge {
  readonly from: string;
  readonly specifier: string;
  readonly target: ImportTarget;
  readonly line: number;
  readonly column: number;
  readonly wildcard: boolean;
}

/** A problem a rule reports, at a file and optionally a position. */
export interface Report {
  readonly message: string;
  readonly path: string;
  readonly line?: number;
  readonly column?: number;
}

/** What a rule sees: the root, tracked files, imports, its options and a way to report. */
export interface RuleContext {
  readonly root: string;
  readonly files: readonly string[];
  readonly edges: readonly GraphEdge[];
  readonly options: RuleOptions;
  readonly report: (report: Report) => void;
}

/** A structure check with its description. */
export interface Rule {
  readonly meta: { readonly description: string };
  readonly check: (context: RuleContext) => void;
}

/** A named set of structure rules. */
export interface Plugin {
  readonly rules?: Readonly<Record<string, Rule>>;
}

/** Configuration of wism: its plugins, which rules run and which files are left out. */
export interface WismConfig {
  readonly plugins?: Readonly<Record<string, Plugin>>;
  readonly rules?: Readonly<Record<string, RuleEntry>>;
  readonly ignores?: readonly string[];
}

/** A problem a rule reported, with its severity, ready to print. */
export interface Diagnostic {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
  readonly severity: Exclude<Severity, "off">;
}
