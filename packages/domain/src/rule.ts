import { Option, Record, Schema } from "effect";

/** What an agent may do with a tool: run it on its own, ask you first, or never run it. */
export const Rule = Schema.Literals(["allow", "ask", "never"]);

export type Rule = typeof Rule.Type;

/** An agent's rules, by tool name, as its file writes them. */
export const Rules = Schema.Record(Schema.String, Rule);

export type Rules = typeof Rules.Type;

/** What a tool touches: goodbots itself, or the outside, which it only reads or also changes. */
export type Reach = "inside" | "reads" | "writes";

const defaults: Readonly<Record<Reach, Rule>> = {
  inside: "allow",
  reads: "allow",
  writes: "ask",
};

/** The rule for one tool: the agent's own, else the default for what the tool touches. */
export const ruleFor = (rules: Rules | undefined, tool: string, reach: Reach): Rule =>
  Option.getOrElse(Record.get(rules ?? {}, tool), () => defaults[reach]);
