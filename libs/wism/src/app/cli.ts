import { runCli as runLinter } from "@masseater.dev/lint-host";
import manifest from "@r_masseater/wism/package.json" with { type: "json" };

import { failedWith } from "#/shared/lib/errors.ts";

import { format } from "./format.ts";
import { lint } from "./index.ts";
import { wismPathspecs, wismSection } from "./section.ts";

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
