import { defineTool } from "@r_masseater/vpa";
import type { LintSettings } from "@r_masseater/vpa-lintframe";

import manifest from "#package.json" with { type: "json" };

import type { Own } from "./lint.ts";
import { linter } from "./linter.ts";
import type { Rule } from "./rule/index.ts";

export type { GraphEdge, ImportTarget, Report, Rule, RuleContext } from "./rule/index.ts";

/** @hime5 wism.index.wism */
export const wism = defineTool({
  key: "wism",
  manifest,
  module: import.meta.url,
  settings: linter.settings,
  check: linter.check,
});

export const { defineRule, definePlugin, nativePlugin } = linter;

/** @stability experimental */
export const checkRepository = linter.check;

declare module "vite" {
  interface UserConfig {
    readonly wism?: LintSettings<Rule, Own>;
  }
}
