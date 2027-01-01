import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { baseName, below, parent, segments } from "@r_masseater/quinvaro";
import { Array as Arr, Option, pipe } from "effect";

/** @hime5 wism-rules.module-path.commands */
const COMMANDS = "bin";

/** @hime5 wism-rules.module-path.source */
export const SOURCE = "src";

/** @hime5 wism-rules.module-path.index-files */
const INDEX_FILES: ReadonlySet<string> = new Set(
  pipe(
    [...SCRIPT_EXTENSIONS, ".d.ts", ".d.mts", ".d.cts"],
    Arr.map((extension) => `index${extension}`),
  ),
);

/** @hime5 wism-rules.module-path.module-path */
export type ModulePath = readonly string[];

export const isIndexFile = (path: string): boolean => INDEX_FILES.has(baseName(path));

export const modulePathOf = (path: string): ModulePath => {
  const names = segments(path);
  if (isIndexFile(path)) {
    return Arr.initNonEmpty(names);
  }
  return names;
};

export const isInsideModule = (entered: ModulePath): boolean =>
  Option.exists(Arr.tail(entered), Arr.isReadonlyArrayNonEmpty);

export const isPublicEntry = (path: string): boolean =>
  parent(path) === COMMANDS ||
  Option.exists(below(SOURCE)(path), (inner) => !isInsideModule(modulePathOf(inner)));
