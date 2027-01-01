import type { defineRule } from "@r_masseater/wism";

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["check"]>[0];

export type Graph = Pick<RuleContext, "files" | "edges" | "exports" | "tests" | "settings">;

export type Edge = Graph["edges"][number];
