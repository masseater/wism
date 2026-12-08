import type { Plugin, Rule } from "#/config/index.ts";

/** Declares a structure rule with its type checked. */
export const defineRule = (rule: Rule): Rule => rule;

/** Declares a plugin of structure rules with its type checked. */
export const definePlugin = (plugin: Plugin): Plugin => plugin;
