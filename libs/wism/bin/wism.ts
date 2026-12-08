#!/usr/bin/env node
import { enableCompileCache } from "node:module";

enableCompileCache();

/** Command line entry loaded after the compile cache is enabled, so the import benefits from it. */
const { runCli } = await import("#/cli.ts");

runCli();
