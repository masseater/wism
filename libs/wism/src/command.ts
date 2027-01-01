import { commandOf } from "@r_masseater/vpa/run";

import { wism } from "./wism.ts";

/**
 * @hime5 wism.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(wism());
