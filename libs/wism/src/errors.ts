import { toolFailed } from "@r_masseater/vpa";
import type { ToolError } from "@r_masseater/vpa";

/** @stability experimental */
export const failedWith =
  (message: string) =>
  (cause: unknown): ToolError =>
    toolFailed(message)(cause);
