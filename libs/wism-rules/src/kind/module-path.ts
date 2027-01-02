import { DECLARATION_EXTENSIONS, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { baseName, below, isInside, parent, segments } from "@r_masseater/quinvaro";
import { Array as Arr, Option, pipe } from "effect";

import { SOURCE } from "./types.ts";

/** @hime5 wism-rules.module-path.commands */
const COMMANDS = "bin";

/** @hime5 wism-rules.module-path.index-names */
const INDEX_NAMES = ["index", "index.server", "index.client"] as const;

/** @hime5 wism-rules.module-path.index-files */
const INDEX_FILES: ReadonlySet<string> = new Set(
  Arr.cartesianWith(
    INDEX_NAMES,
    [...SCRIPT_EXTENSIONS, ...DECLARATION_EXTENSIONS],
    (name, extension) => `${name}${extension}`,
  ),
);

/** @hime5 wism-rules.module-path.module-path */
export type ModulePath = readonly string[];

export const isBinary = isInside(COMMANDS);

export const isIndexFile = (path: string): boolean => INDEX_FILES.has(baseName(path));

export const modulePathOf = (path: string): ModulePath => {
  const names = segments(path);
  if (isIndexFile(path)) {
    return Arr.initNonEmpty(names);
  }
  return names;
};

export const sharedPath = (left: ModulePath, right: ModulePath): ModulePath =>
  pipe(
    Arr.zip(left, right),
    Arr.takeWhile(([one, other]) => one === other),
    Arr.map(([name]) => name),
  );

export const isInsideModule = (entered: ModulePath): boolean =>
  Option.exists(Arr.tail(entered), Arr.isReadonlyArrayNonEmpty);

export const isPublicEntry = (path: string): boolean =>
  parent(path) === COMMANDS ||
  Option.exists(below(SOURCE)(path), (inner) => !isInsideModule(modulePathOf(inner)));
