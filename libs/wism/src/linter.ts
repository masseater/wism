import { defineLinter } from "@r_masseater/vpa-lintframe";

import { lint } from "./lint.ts";
import type { Rule } from "./rule/index.ts";
import { OwnSchema } from "./settings.ts";

/**
 * @hime5 wism.linter.linter
 * @stability experimental
 */
export const linter: ReturnType<typeof defineLinter<Rule, typeof OwnSchema.fields>> = defineLinter({
  files: ["**"],
  scope: "repository",
  settings: OwnSchema,
  lint,
});
