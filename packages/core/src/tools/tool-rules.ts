import type { Rules } from "@goodbots/domain/rule";
import { ruleFor } from "@goodbots/domain/rule";
import type { Schema } from "effect";
import { Context } from "effect";
import { Tool } from "effect/ai";

/** Whether an agent with `rules` may run `tool` without asking: tools that act outside goodbots ask by default. */
export const allows = (
  tool: { readonly name: string; readonly annotations: Context.Context<never> },
  rules: Rules | undefined,
) => ruleFor(rules, tool.name, Context.get(tool.annotations, Tool.OpenWorld)) === "allow";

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
) => tool.setNeedsApproval(!allows(tool, rules));

export * as ToolRules from "./tool-rules.ts";
