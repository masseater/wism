import { defineLinter } from "@r_masseater/vpa-lintframe";
import { Schema } from "effect";

import { lint } from "./lint.ts";
import type { Rule } from "./rule/index.ts";

/** @hime5 wism.linter.settings */
const SettingsSchema = Schema.Struct({});

/**
 * @hime5 wism.linter.linter
 * @stability experimental
 */
export const linter = defineLinter<Rule, typeof SettingsSchema.fields>({
  files: ["**"],
  scope: "repository",
  settings: SettingsSchema,
  lint,
});
