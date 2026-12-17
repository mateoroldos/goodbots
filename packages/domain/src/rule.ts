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

/** What decided a tool's rule. */
export const RuledBy = Schema.TaggedUnion({
  /** The default for what the tool touches, as no line in the agent's file covers it. */
  Default: {},
  /** A line in the agent's file, such as `SendEmail: ask`. */
  AgentFile: { key: Schema.String, rule: Rule },
  /** The turn holds text from outside goodbots, so it asks although a rule allows the tool. */
  ReadOutside: {},
});

export type RuledBy = typeof RuledBy.Type;

/** A tool's rule, with what decided it. */
export interface Ruling {
  readonly rule: Rule;
  readonly by: RuledBy;
}

/**
 * The rule for one tool: the agent's own, else the default for what the tool touches. A turn that read outside asks
 * before it changes anything there, even when a rule allows it.
 */
export const ruleFor = ({ rules, readOutside }: Policy, tool: string, reach: Reach): Ruling => {
  const usual = Option.match(Record.get(rules ?? {}, tool), {
    onNone: (): Ruling => ({ rule: defaults[reach], by: RuledBy.cases.Default.make({}) }),
    onSome: (rule) => ({ rule, by: RuledBy.cases.AgentFile.make({ key: tool, rule }) }),
  });

  return readOutside && reach === "writes" && usual.rule === "allow"
    ? { rule: "ask", by: RuledBy.cases.ReadOutside.make({}) }
    : usual;
};
