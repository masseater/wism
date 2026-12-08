import type { WismConfig } from "#/config/index.ts";

declare module "vite" {
  interface UserConfig {
    readonly wism?: WismConfig;
  }
}

export type { WismConfig } from "#/config/index.ts";
