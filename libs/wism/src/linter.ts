import { defineLinter } from "@r_masseater/vpa-lintframe";

import { OwnSettings, lint } from "./lint.ts";
import type { Rule } from "./rule/index.ts";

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
