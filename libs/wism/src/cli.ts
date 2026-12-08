import { runCli as runLinter } from "@r_masseater/lint-host";
import manifest from "@r_masseater/wism/package.json" with { type: "json" };

import { failedWith } from "#/errors.ts";

import { format } from "./format.ts";
import { lint } from "./index.ts";
import { wismPathspecs, wismSection } from "./section.ts";

/**
 * Entry point of the executable that runs the shared linter command line with the wism settings
 * section.
 */
export const runCli = (): void => {
  runLinter({
    name: "wism",
    version: manifest.version,
    description: manifest.description,
    section: wismSection,
    pathspecs: wismPathspecs,
    lint,
    format,
    failWith: failedWith,
  });
};
