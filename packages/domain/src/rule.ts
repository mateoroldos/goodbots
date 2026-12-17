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

/** What decides an agent's rule for a tool, at one step of a turn. */
export interface Policy {
  readonly rules: Rules | undefined;
  /** Whether the turn has read text from outside goodbots, which can carry someone else's instructions. */
  readonly readOutside: boolean;
}

/**
 * The rule for one tool: the agent's own, else the default for what the tool touches. A turn that read outside asks
 * before it changes anything there, even when a rule allows it.
 */
export const ruleFor = ({ rules, readOutside }: Policy, tool: string, reach: Reach): Rule => {
  const rule = Option.getOrElse(Record.get(rules ?? {}, tool), () => defaults[reach]);

  return readOutside && reach === "writes" && rule === "allow" ? "ask" : rule;
};
