import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import type { Effect } from "effect";

type ToolError = Effect.Error<typeof installAll>;

/** @stability experimental */
export const failedWith =
  (message: string) =>
  (cause: unknown): ToolError =>
    toolFailed(message)(cause);
