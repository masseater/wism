import { defineTool } from "@r_masseater/vpa";

import type { Fields, Rule, WrittenRule } from "#/rule/index.ts";
import manifest from "#package.json" with { type: "json" };

import { linter } from "./linter.ts";

type Frame = typeof linter;

type WismSettings = Frame["settings"]["Type"];

/** @hime5 wism.index.wism */
const WISM: ReturnType<typeof defineTool<"wism", Frame["settings"]["Type"], unknown>> = defineTool({
  key: "wism",
  manifest,
  module: import.meta.url,
  settings: linter.settings,
  check: linter.check,
  rules: linter.rules,
  takes: "pathspecs",
  fixes: true,
});

/** @stability experimental */
export const wism = (): typeof WISM => WISM;

export const defineRule = <Own extends Fields>(rule: WrittenRule<Own>): Rule =>
  linter.defineRule(rule);

export const definePlugin: Frame["definePlugin"] = linter.definePlugin;

export const nativePlugin: Frame["nativePlugin"] = linter.nativePlugin;

declare module "vite" {
  interface UserConfig {
    readonly wism?: WismSettings;
  }
}
