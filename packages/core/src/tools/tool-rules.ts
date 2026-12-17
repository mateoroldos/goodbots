import type { Reach, Rules } from "@goodbots/domain/rule";
import { ruleFor } from "@goodbots/domain/rule";
import type { Schema } from "effect";
import { Array, Context, Record, Result } from "effect";
import { Tool } from "effect/ai";

interface Annotated {
  readonly name: string;
  readonly annotations: Context.Context<never>;
}

/** What `tool` says it touches. One that says nothing writes outside, so it asks. */
const reachOf = ({ annotations }: Annotated): Reach => {
  if (!Context.get(annotations, Tool.OpenWorld)) {
    return "inside";
  }

  return Context.get(annotations, Tool.Readonly) ? "reads" : "writes";
};

/** The rule an agent with `rules` follows for `tool`. */
export const ruleOf = (tool: Annotated, rules: Rules | undefined) =>
  ruleFor(rules, tool.name, reachOf(tool));

/** The names of the `tools` an agent with `rules` sees: all but those its rules never allow. */
export const offered = (tools: Readonly<Record<string, Annotated>>, rules: Rules | undefined) =>
  Array.filterMap(Record.values(tools), (tool) =>
    ruleOf(tool, rules) === "never" ? Result.failVoid : Result.succeed(tool.name),
  );

/**
 * `tool` as an agent with `rules` may use it. A call its rule doesn't allow outright comes back unrun, as an
 * approval request, and the step's other calls still run.
 */
export const apply = <
  Name extends string,
  Config extends {
    readonly parameters: Schema.Constraint;
    readonly success: Schema.Constraint;
    readonly failure: Schema.Constraint;
    readonly failureMode: Tool.FailureMode;
  },
  Requirements,
>(
  tool: Tool.Tool<Name, Config, Requirements>,
  rules: Rules | undefined,
) => tool.setNeedsApproval(ruleOf(tool, rules) !== "allow");

export * as ToolRules from "./tool-rules.ts";
