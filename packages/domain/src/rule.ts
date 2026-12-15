import { Option, Record, Schema } from "effect";

/** What an agent may do with a tool: run it on its own, ask you first, or never run it. */
export const Rule = Schema.Literals(["allow", "ask", "never"]);

export type Rule = typeof Rule.Type;

/** An agent's rules, by tool name, as its file writes them. */
export const Rules = Schema.Record(Schema.String, Rule);

export type Rules = typeof Rules.Type;

/**
 * The rule for one tool: the agent's own, else ask for a tool that acts outside goodbots, and allow one that
 * doesn't. Nothing goes out without a rule that allows it.
 */
export const ruleFor = (rules: Rules | undefined, tool: string, outside: boolean): Rule =>
  Option.getOrElse(Record.get(rules ?? {}, tool), () => (outside ? "ask" : "allow"));
