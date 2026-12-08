import type { WismConfig } from "#/config/index.ts";

declare module "vite" {
  /** Adds the wism linter settings to the Vite config so they can live in vite.config.ts. */
  interface UserConfig {
    readonly wism?: WismConfig;
  }
}

export type { WismConfig } from "#/config/index.ts";
