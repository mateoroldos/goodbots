import type { ToolResultPart } from "@goodbots/domain/message";
import type { Policy, Ruling, Subject } from "@goodbots/domain/rule";
import { decide, ruleFor, toolRuleOf } from "@goodbots/domain/rule";
import { Array, Context, Predicate, Record, Result, Schema } from "effect";
import { Tool } from "effect/ai";

interface Annotated {
  readonly name: string;
  readonly annotations: Context.Context<never>;
}

/** Whether `tool` reaches outside goodbots, to read or to change something, so its results can hold text anyone wrote. */
export const reachesOutside = ({ annotations }: Annotated) =>
  Context.get(annotations, Tool.OpenWorld);

/** Whether `tool` changes something outside goodbots. One that says nothing of what it touches does. */
export const changesOutside = ({ annotations }: Annotated) =>
  Context.get(annotations, Tool.OpenWorld) && !Context.get(annotations, Tool.Readonly);

/** Set on a tool that only serves the others, so a `default` line doesn't cover it. */
export const ServesOthers = Context.Reference<boolean>("@goodbots/core/ToolRules/ServesOthers", {
  defaultValue: () => false,
});

/**
 * Set on a tool that stays inside goodbots but can give back a text with outside text behind it: which of its results
 * do, as the model reads them.
 */
export const RepeatsOutside = Context.Reference<Schema.Top>(
  "@goodbots/core/ToolRules/RepeatsOutside",
  { defaultValue: () => Schema.Never },
);

/** Whether what `tool` answered can hold text anyone wrote. */
export const holdsOutside = (tool: Annotated, { result }: Pick<ToolResultPart, "result">) =>
  reachesOutside(tool) || Schema.is(Context.get(tool.annotations, RepeatsOutside))(result);

/** `tool` as a rule sees it. */
const subjectOf = (tool: Annotated): Subject => ({
  name: tool.name,
  changes: changesOutside(tool),
  serves: Context.get(tool.annotations, ServesOthers),
});

/** What the `nth` call of `tool` in its turn does under `policy`, and what decided it. */
export const ruleOf = (tool: Annotated, policy: Policy, nth = 1) =>
  decide(policy, subjectOf(tool), nth);

/** Each of `tools` with its rule under `policy`. */
export const ruled = (tools: Readonly<Record<string, Annotated>>, policy: Policy) =>
  Array.map(Record.values(tools), (tool) => ({
    name: tool.name,
    ...toolRuleOf(policy, subjectOf(tool)),
  }));

/** The names of the `tools` an agent sees under `policy`: all but those its rules never allow. */
export const offered = (
  tools: Readonly<Record<string, Annotated>>,
  policy: Pick<Policy, "rules" | "install">,
) =>
  Array.filterMap(Record.values(tools), (tool) =>
    ruleFor(policy, subjectOf(tool)).rule === "never" ? Result.failVoid : Result.succeed(tool.name),
  );

const refusedByInstall = "goodbots.yaml's rules don't allow this tool. It did not run.";

const refusedByAgent = "This agent's rules don't allow this tool. It did not run.";

/** What a call answers when `ruling` never allows its tool: whose rules they are, and that it didn't run. */
export const refusal = ({ by }: Pick<Ruling, "by">) =>
  Predicate.isTagged(by, "InstallFile") ? refusedByInstall : refusedByAgent;

/** Whether a call's `result` is a `refusal`. */
export const isRefusal = (result: ToolResultPart["result"]) =>
  result === refusedByInstall || result === refusedByAgent;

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
