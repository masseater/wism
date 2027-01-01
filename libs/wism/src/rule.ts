import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { Effect, Schema } from "effect";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

export type Fields = NonNullable<RuleMeta["options"]>["fields"];

/** @stability experimental */
export type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @stability experimental */
export type ToolError = Effect.Error<typeof installAll>;

/** @hime5 wism.types.import-target */
export type ImportTarget =
  | { readonly type: "file"; readonly value: string }
  | {
      readonly type: "module";
      readonly crate: string;
      readonly from: readonly string[];
      readonly module: readonly string[];
      readonly item: readonly string[];
      readonly file?: string;
    };

/** @hime5 wism.types.imported-name */
export interface ImportedName {
  readonly name: string;
  readonly as?: string;
}

/** @hime5 wism.types.graph-edge */
export interface GraphEdge {
  readonly from: string;
  readonly specifier: string;
  readonly target: ImportTarget;
  readonly line: number;
  readonly column: number;
  readonly names: readonly ImportedName[];
  readonly isTest: boolean;
}

/**
 * @hime5 wism.types.report
 * @stability experimental
 */
export type Report = Pick<Finding, "file" | "message" | "fix"> &
  Partial<Pick<Finding, "line" | "column">>;

/** @hime5 wism.types.graph */
export interface Graph {
  readonly root: string;
  readonly files: readonly string[];
  readonly edges: readonly GraphEdge[];
  readonly exports: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly tests: readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface RuleContext<Options> extends Graph {
  readonly options: Options;
  readonly report: (report: Report) => void;
}

type Check<Options> = (context: RuleContext<Options>) => void | Effect.Effect<void, string>;

export interface WrittenRule<Own extends Fields> extends RuleMeta {
  readonly options?: Schema.Struct<Own>;
  readonly check: Check<Schema.Struct.Type<Own>>;
}

/** @hime5 wism.types.rule */
export interface Rule extends RuleMeta {
  readonly check: Check<never>;
}

export interface ActiveRule<Options> {
  readonly id: string;
  readonly options: Options;
  readonly rule: { readonly check: Check<Options> };
}
