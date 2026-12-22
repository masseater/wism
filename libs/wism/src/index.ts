import { defineTool } from "@r_masseater/vpa";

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
});

/** @stability experimental */
export const wism = (): typeof WISM => WISM;

export const defineRule: Frame["defineRule"] = linter.defineRule;

export const definePlugin: Frame["definePlugin"] = linter.definePlugin;

export const nativePlugin: Frame["nativePlugin"] = linter.nativePlugin;

/** @stability experimental */
export const checkRepository: Frame["check"] = linter.check;

declare module "vite" {
  interface UserConfig {
    readonly wism?: WismSettings;
  }
}
