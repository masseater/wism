import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { linter } from "./linter.ts";

type WismSettings = (typeof linter)["settings"]["Type"];

/** @hime5 wism.wism.tool */
const WISM: ReturnType<typeof defineTool<"wism", WismSettings, unknown>> = defineTool({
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

declare module "vite" {
  interface UserConfig {
    readonly wism?: WismSettings;
  }
}
