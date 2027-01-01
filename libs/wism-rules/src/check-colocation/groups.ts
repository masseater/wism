import { Array as Arr, Option, Order, Record as Rec, pipe } from "effect";

import type { Finding } from "#/finding.ts";
import { listed } from "#/finding.ts";
import type { Production, Symbols } from "#/production/index.ts";

import { stayingSymbols } from "./gravity.ts";

/** @hime5 wism-rules.groups.group */
interface Group {
  readonly names: readonly string[];
  readonly users: ReadonlySet<string>;
}

const groupOf = ({ names, consumers }: Symbols): Group => ({
  names,
  users: new Set(
    pipe(
      consumers,
      Arr.map(({ file }) => file),
    ),
  ),
});

const joined = (groups: readonly Group[], added: Group): readonly Group[] => {
  const isApart = ({ users }: Group): boolean => users.isDisjointFrom(added.users);
  const together = pipe(
    groups,
    Arr.filter((group) => !isApart(group)),
    Arr.append(added),
  );
  return [
    ...pipe(groups, Arr.filter(isApart)),
    {
      names: pipe(
        together,
        Arr.flatMap(({ names }) => names),
      ),
      users: new Set(
        pipe(
          together,
          Arr.flatMap(({ users }) => [...users]),
        ),
      ),
    },
  ];
};

const groupsIn = (symbols: readonly Symbols[]): readonly Group[] => {
  let groups: readonly Group[] = [];
  for (const found of symbols) {
    groups = joined(groups, groupOf(found));
  }
  return groups;
};

const splitOf = (symbols: Arr.NonEmptyReadonlyArray<Symbols>): readonly Finding[] => {
  const { file } = Arr.headNonEmpty(symbols).source;
  const groups = pipe(
    groupsIn(symbols),
    Arr.map(({ names }) => listed(names)),
    Arr.sortBy(Order.String),
  );
  return pipe(
    Arr.tail(groups),
    Option.filter((others) => Arr.isReadonlyArrayNonEmpty(others)),
    Option.map(() => ({
      file,
      message: `declares groups that share neither code nor a file that uses them: ${Arr.join(groups, "; ")}. Give each group a file of its own.`,
    })),
    Option.toArray,
  );
};

export const scatteredExports = (production: Production): readonly Finding[] =>
  pipe(
    stayingSymbols(production),
    Arr.groupBy(({ source }) => source.file),
    Rec.values,
    Arr.flatMap(splitOf),
  );
