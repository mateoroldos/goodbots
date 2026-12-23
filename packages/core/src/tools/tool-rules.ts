import type { Policy, Reach, Ruling } from "@goodbots/domain/rule";
import { ruleFor } from "@goodbots/domain/rule";
import type { Schema } from "effect";
import { Array, Context, Predicate, Record, Result } from "effect";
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

/** Whether `tool` only reads outside goodbots, so its results can hold text anyone wrote. */
export const readsOutside = (tool: Annotated) => reachOf(tool) === "reads";

/** The rule an agent follows for `tool` under `policy`, and what decided it. */
export const ruleOf = (tool: Annotated, policy: Policy) =>
  ruleFor(policy, tool.name, reachOf(tool));

/** The `tools` an agent sees under `policy`, all but those its rules never allow, each with whether it asks first. */
export const ruled = (tools: Readonly<Record<string, Annotated>>, policy: Policy) =>
  Array.filterMap(Record.values(tools), (tool) => {
    const { rule } = ruleOf(tool, policy);

    return rule === "never" ? Result.failVoid : Result.succeed({ name: tool.name, rule });
  });

/** The names of those tools. */
export const offered = (tools: Readonly<Record<string, Annotated>>, policy: Policy) =>
  Array.map(ruled(tools, policy), ({ name }) => name);

/** What a call answers when `ruling` never allows its tool: whose rules they are, and that it didn't run. */
export const refusal = ({ by }: Ruling) =>
  Predicate.isTagged(by, "InstallFile")
    ? "goodbots.yaml's rules don't allow this tool. It did not run."
    : "This agent's rules don't allow this tool. It did not run.";

/**
 * `tool` as an agent may use it under `policy`. A call its rule doesn't allow outright comes back unrun, as an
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
  policy: Policy,
) => tool.setNeedsApproval(ruleOf(tool, policy).rule !== "allow");

export * as ToolRules from "./tool-rules.ts";
