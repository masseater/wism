import { defineLinter } from "@r_masseater/vpa-lintframe";

import { OwnSettings, lint } from "./lint.ts";
import type { Fields, Rule, WrittenRule } from "./rule/index.ts";

/**
 * @hime5 wism.linter.linter
 * @stability experimental
 */
export const linter: ReturnType<typeof defineLinter<Rule, typeof OwnSettings.fields>> =
  defineLinter({
    files: ["**"],
    scope: "repository",
    settings: OwnSettings,
    lint,
  });

export const defineRule = <Own extends Fields>(rule: WrittenRule<Own>): Rule =>
  linter.defineRule(rule);

export const definePlugin: (typeof linter)["definePlugin"] = linter.definePlugin;

export const nativePlugin: (typeof linter)["nativePlugin"] = linter.nativePlugin;
