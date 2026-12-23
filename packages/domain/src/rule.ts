import { Option, Predicate, Record, Schema } from "effect";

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

/**
 * The install's rules, from `goodbots.yaml`; `unreadable` while goodbots can't tell what they are, because the file
 * or its `rules:` block can't be read. Then every tool asks, since a `never` may be among the lines it can't see.
 */
export const InstallRules = Schema.Union([Rules, Schema.Literal("unreadable")]);

export type InstallRules = typeof InstallRules.Type;

/** What decides an agent's rule for a tool, at one step of a turn. */
export interface Policy {
  readonly rules: Rules | undefined;
  readonly install: InstallRules;
  /** Whether the thread has read text from outside goodbots, which can carry someone else's instructions. */
  readonly readOutside: boolean;
  /** Whether such a thread asks before it changes anything there, even when a rule allows it. */
  readonly webMark: boolean;
}

/** What decided a tool's rule. */
export const RuledBy = Schema.TaggedUnion({
  /** The default for what the tool touches, as no line in the agent's file covers it. */
  Default: {},
  /** A line in the agent's file, such as `SendEmail: ask`. */
  AgentFile: { key: Schema.String, rule: Rule },
  /** A line under `rules:` in `goodbots.yaml`: a `never`, or one for a tool the agent's file has no line for. */
  InstallFile: { key: Schema.String, rule: Rule },
  /** `goodbots.yaml`'s rules can't be read, so a tool asks unless the agent's file is stricter. */
  InstallUnreadable: {},
  /**
   * The thread holds text from outside goodbots, which may be what asks for this call. It comes before the line that
   * asks, if one does, and asks where a rule allows the tool.
   */
  ReadOutside: {},
  /** The address a call would read isn't in the thread, so it asks whatever rule there is, but a `never`. */
  NotInThread: {},
  /**
   * A page gave the address a call would read, on a site new to the thread, so it asks whatever rule
   * there is, but a `never`. Approving it allows `site` for the thread. `foundOn` is the page, when goodbots knows it; or
   * `redirectedFrom` the link that redirects there.
   */
  NewSite: {
    site: Schema.String,
    foundOn: Schema.optionalKey(Schema.String),
    redirectedFrom: Schema.optionalKey(Schema.String),
  },
});

export type RuledBy = typeof RuledBy.Type;

/** A tool's rule, with what decided it. */
export interface Ruling {
  readonly rule: Rule;
  readonly by: RuledBy;
}

/**
 * The line written for `tool`, if any: the agent's own, else the install's. But an install's `never` is a floor, which
 * no agent's line loosens; and while the install's rules can't be read, all but an agent's `never` ask for that
 * reason, as a `never` may be among them.
 */
export const written = (
  { rules, install }: Pick<Policy, "rules" | "install">,
  tool: string,
): Option.Option<Ruling> => {
  const own = Option.map(Record.get(rules ?? {}, tool), (rule): Ruling => ({
    rule,
    by: RuledBy.cases.AgentFile.make({ key: tool, rule }),
  }));

  const shared =
    install === "unreadable"
      ? Option.some<Ruling>({ rule: "ask", by: RuledBy.cases.InstallUnreadable.make({}) })
      : Option.map(Record.get(install, tool), (rule): Ruling => ({
          rule,
          by: RuledBy.cases.InstallFile.make({ key: tool, rule }),
        }));

  const isFloor = ({ rule, by }: Ruling) =>
    rule === "never" ||
    (Predicate.isTagged(by, "InstallUnreadable") &&
      !Option.exists(own, (line) => line.rule === "never"));

  return Option.orElse(Option.filter(shared, isFloor), () => Option.orElse(own, () => shared));
};

/**
 * The rule for one tool: the agent's own line, else the install's, else the default for what the tool touches. A
 * thread that read outside asks before it changes anything there, even when a rule allows it, unless the web mark is off;
 * and whatever makes a call ask then, the ruling says that the thread read outside, as that is what you should know before you approve it.
 */
export const ruleFor = (policy: Policy, tool: string, reach: Reach): Ruling => {
  const { readOutside, webMark } = policy;

  const usual = Option.getOrElse(written(policy, tool), (): Ruling => ({
    rule: defaults[reach],
    by: RuledBy.cases.Default.make({}),
  }));

  const asks = usual.rule === "ask" || (webMark && usual.rule === "allow" && reach === "writes");

  return readOutside && asks ? { rule: "ask", by: RuledBy.cases.ReadOutside.make({}) } : usual;
};
