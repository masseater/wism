import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Boolean as Bool, Effect, Struct, pipe } from "effect";
import { array, boolean, constantFrom, nat, option, record, string, tuple } from "fast-check";

import type { ActiveRule, Finding, Graph, Report, RuleContext } from "#/rule/index.ts";

import { runRules } from "./run-rules.ts";

/** @hime5 wism.test.run.limited */
type Limited = Readonly<{ limit: number }>;

/** @hime5 wism.test.run.runs */
const RUNS = 100;

/** @hime5 wism.test.run.one */
const ONE = 1;

/** @hime5 wism.test.run.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 wism.test.run.findings */
const FINDINGS = "findings";

/** @hime5 wism.test.run.contexts */
const CONTEXTS = "contexts";

/** @hime5 wism.test.run.files */
const FILES = ["a.ts", "b.ts", "docs/c.md"] as const;

/** @hime5 wism.test.run.modules */
const MODULES: Graph["modules"] = { "src/lib.rs": [] };

/** @hime5 wism.test.run.settings */
const SETTINGS: Graph["settings"] = { local: { depth: 2 } };

/** @hime5 wism.test.run.written-report */
interface WrittenReport {
  readonly file: string;
  readonly message: string;
  readonly line: number | null;
  readonly column: number | null;
  readonly fix: readonly [number, number] | null;
}

/** @hime5 wism.test.run.written-rule */
interface WrittenRule {
  readonly id: string;
  readonly isEffect: boolean;
  readonly limit: number;
  readonly reports: readonly WrittenReport[];
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const fixOf = ({ fix }: WrittenReport): Pick<Report, "fix"> => {
  if (fix === null) {
    return {};
  }
  const [start, end] = fix;
  return { fix: { start, end, text: "" } };
};

const lineOf = ({ line }: WrittenReport): Pick<Report, "line"> => {
  if (line === null) {
    return {};
  }
  return { line };
};

const columnOf = ({ column }: WrittenReport): Pick<Report, "column"> => {
  if (column === null) {
    return {};
  }
  return { column };
};

const expectedFindings = (rules: readonly WrittenRule[]): readonly Finding[] =>
  pipe(
    rules,
    Arr.flatMap(({ id, reports }) =>
      pipe(
        reports,
        Arr.map((written) => ({
          rule: id,
          file: written.file,
          line: written.line ?? ONE,
          column: written.column ?? ONE,
          message: written.message,
          ...fixOf(written),
        })),
      ),
    ),
  );

const expectedContext = ({ limit }: WrittenRule): Omit<RuleContext<Limited>, "report"> => ({
  root: "/repo",
  files: FILES,
  edges: [],
  modules: MODULES,
  settings: SETTINGS,
  options: { limit },
});

const ruleOf = (
  { id, isEffect, limit, reports }: WrittenRule,
  seen: (context: RuleContext<Limited>) => void,
): ActiveRule<Limited> => {
  const reportAll = ({ report }: RuleContext<Limited>): void => {
    for (const written of reports) {
      const { file, message } = written;
      report({
        file,
        message,
        ...lineOf(written),
        ...columnOf(written),
        ...fixOf(written),
      });
    }
  };
  const now = (context: RuleContext<Limited>): void => {
    seen(context);
    reportAll(context);
  };
  const later = Effect.fn(function* later(context: RuleContext<Limited>) {
    seen(context);
    yield* Effect.yieldNow;
    reportAll(context);
  });
  const check = Bool.match(isEffect, {
    onTrue: (): typeof later | typeof now => later,
    onFalse: (): typeof later | typeof now => now,
  });
  return {
    id,
    options: { limit },
    rule: { check },
  };
};

/** @hime5 wism.test.run.position-arbitrary */
const position = option(nat({ max: 9 }));

/** @hime5 wism.test.run.range-arbitrary */
const range = tuple(nat({ max: 3 }), nat({ max: 3 }));

/** @hime5 wism.test.run.report-arbitrary */
const writtenReport = record({
  file: constantFrom(...FILES),
  message: string({ maxLength: 4 }),
  line: position,
  column: position,
  fix: option(range),
});

/** @hime5 wism.test.run.rule-arbitrary */
const writtenRule = record({
  id: constantFrom("local/first", "local/second", "structure/placement"),
  isEffect: boolean(),
  limit: nat({ max: 5 }),
  reports: array(writtenReport, { maxLength: 4 }),
});

oracleProperty({
  id: "wism.run-rules.findings",
  owns: ["src/run-rules.ts#runRules"],
  law: {
    statement:
      "runRules hands every rule the graph, the settings and its own options, runs the Effect a rule returns, and turns every report into one finding of that rule, in the order of the rules and of their reports, at the reported position or at 1:1, with the reported fix.",
    authority: "libs/wism/skills/write-rules/SKILL.md, what check receives and what report records",
    limits:
      "Evaluated on up to four rules with up to four reports each over three files. No rule fails here; lint.boundary.test.ts runs the ones that do.",
  },
  histories: {
    arbitrary: array(writtenRule, { maxLength: 4 }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (rules: readonly WrittenRule[]) => ({
    findings: expectedFindings(rules),
    contexts: pipe(rules, Arr.map(expectedContext)),
  }),
  driver: (rules: readonly WrittenRule[], observe) => {
    const contexts: Omit<RuleContext<Limited>, "report">[] = [];
    const seen = (context: RuleContext<Limited>): void => {
      contexts.push(Struct.omit(context, ["report"]));
    };
    const active = pipe(
      rules,
      Arr.map((rule) => ruleOf(rule, seen)),
    );
    const graph = {
      root: "/repo",
      files: FILES,
      edges: [],
      modules: MODULES,
      settings: SETTINGS,
    };
    return runRules(active)(graph).pipe(
      Effect.flatMap((findings) =>
        Effect.sync(() => {
          observe(FINDINGS, findings);
          observe(CONTEXTS, contexts);
        }),
      ),
      Effect.runPromise,
    );
  },
  check: (_rules, observations, expected) =>
    differs(
      FINDINGS,
      "one finding per report",
      observedAt(observations, FINDINGS),
      expected.findings,
    ) ??
    differs(
      CONTEXTS,
      "graph, settings and options of the rule",
      observedAt(observations, CONTEXTS),
      expected.contexts,
    ) ??
    pass,
});
