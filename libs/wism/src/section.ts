import { pathspecsOf, sectionOf } from "@r_masseater/lint-host";

import type { WismConfig } from "#/config/index.ts";

/**
 * Reads wism's settings from the shared lint configuration, falling back to no settings when the
 * section is absent.
 */
export const wismSection = sectionOf<WismConfig>({ name: "wism", fallback: {} });

/**
 * Git pathspecs wism checks by default: the whole repository minus vendored, generated and
 * documentation files.
 */
export const wismPathspecs = pathspecsOf({
  defaults: ["."],
  unowned: [
    ":(exclude,attr:linguist-vendored)",
    ":(exclude,attr:linguist-generated)",
    ":(exclude,attr:linguist-documentation)",
  ],
});
