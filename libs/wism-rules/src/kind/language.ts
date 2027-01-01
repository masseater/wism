import { hasExtension } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import { SOURCE_EXTENSIONS } from "./types.ts";
import type { Language } from "./types.ts";

/** @hime5 wism-rules.language.languages */
const LANGUAGES = pipe(SOURCE_EXTENSIONS, Rec.map(hasExtension), Rec.toEntries);

export const languageOf = (file: string): Option.Option<Language> =>
  pipe(
    LANGUAGES,
    Arr.findFirst(([, isWrittenIn]) => isWrittenIn(file)),
    Option.map(([language]) => language),
  );
