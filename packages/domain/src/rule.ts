import { Option, Record, Schema } from "effect";
import { ConnectionId, partsOf, toolPrefix } from "./connection.ts";

/**
 * What an agent may do with a tool: run it without asking, ask you once the thread holds text from outside goodbots,
 * ask you every time, or never run it. From the loosest to the strictest.
 */
export const Rule = Schema.Literals(["allow", "ask-after-outside", "ask", "never"]);

export type Rule = typeof Rule.Type;

/** The key of the line that covers every tool without one of its own. No tool takes this name. */
export const defaultKey = "default";

/** The key of the line that covers a connection's tools, `linear__*`, for one of them, such as `linear__create_issue`. */
export const connectionKeyOf = (tool: string) =>
  Option.map(partsOf(tool), ({ connection }) => `${toolPrefix(connection)}*`);

const isConnectionId = Schema.is(ConnectionId);

/** Whether `key` holds a `*` where goodbots can't tell which tools it covers: one stands only for a connection's, as in `linear__*`. */
export const isUnclearKey = (key: string) =>
  key.includes("*") &&
  !Option.exists(
    partsOf(key),
    ({ connection, tool }) => tool === "*" && isConnectionId(connection),
  );

/** An agent's rules, as its file writes them: by tool name, by connection as `linear__*`, and its `default`. */
export const Rules = Schema.Record(Schema.String, Rule);

export type Rules = typeof Rules.Type;

/** One tool's own line in an agent's file, as you change it. A side without a rule is a file without the line. */
export interface RuleChange {
  readonly tool: string;
  /** The line you saw when you changed it. */
  readonly from: Rule | undefined;
  readonly to: Rule | undefined;
}

/**
 * The install's rules, from `goodbots.yaml`; `unreadable` while goodbots can't tell what they are, because the file
 * or its `rules:` block can't be read, or a rule is outside that block or for a name in another case. Then every tool asks, unless its agent never may use it, since a `never` may be among the lines it can't see.
 */
export const InstallRules = Schema.Union([Rules, Schema.Literal("unreadable")]);

export type InstallRules = typeof InstallRules.Type;

/** A tool, as far as a rule goes by it. */
export interface Subject {
  readonly name: string;
  /** Whether it changes something outside goodbots. */
  readonly changes: boolean;
  /** Whether it only serves the other tools, as the one that reads on in their long results: no default covers it. */
  readonly serves: boolean;
}

/** What decides an agent's rule for a tool, at one step of a turn. */
export interface Policy {
  readonly rules: Rules | undefined;
  readonly install: InstallRules;
  /** Whether the thread holds text from outside goodbots, read there or behind what it was given, which can carry someone else's instructions. */
  readonly outside: boolean;
}

/** What decided a tool's rule. */
export const RuledBy = Schema.TaggedUnion({
  /** No line covers the tool, so it runs. */
  Default: {},
  /** A line in the agent's file, such as `SendEmail: ask`. */
  AgentFile: { key: Schema.String, rule: Rule },
  /** A line under `rules:` in `goodbots.yaml`: a `never`, or one for a tool the agent's file has no line for. */
  InstallFile: { key: Schema.String, rule: Rule },
  /** `goodbots.yaml`'s rules can't be read, so a tool asks unless the agent's file is stricter. */
  InstallUnreadable: {},
  /** It is the `count`th call in its turn of a tool that changes something outside, which no rule stops: a loop would. */
  ManyCalls: { count: Schema.Int },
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

/** The rule that covers a tool, with where it is written. The other reasons of `RuledBy` are about one call. */
export interface Written {
  readonly rule: Rule;
  readonly by: Extract<
    RuledBy,
    { readonly _tag: "Default" | "AgentFile" | "InstallFile" | "InstallUnreadable" }
  >;
}

/** What one call does: it runs, asks or is refused, with what decided that. */
export interface Ruling {
  readonly rule: Exclude<Rule, "ask-after-outside">;
  readonly by: RuledBy;
}

/**
 * The line of `rules` that covers a tool, with its key: the tool's own, else its connection's, else the default. One
 * for more than one tool that asks covers only a tool that changes something outside, so one careful line doesn't make
 * every search ask.
 */
const lineIn = (rules: Rules, { name, changes, serves }: Subject) => {
  const lineOf = (key: string) => Option.map(Record.get(rules, key), (rule) => ({ key, rule }));

  const covers = ({ rule }: { readonly rule: Rule }) =>
    !serves && (changes || rule === "allow" || rule === "never");

  return lineOf(name).pipe(
    Option.orElse(() => Option.filter(Option.flatMap(connectionKeyOf(name), lineOf), covers)),
    Option.orElse(() => Option.filter(lineOf(defaultKey), covers)),
  );
};

/**
 * The rule for `tool`, that of the line that covers it: the agent's own, else the install's, else `allow`. But an
 * install's `never` is a floor, which no agent's line loosens; and while the install's rules can't be read, all but an
 * agent's `never` ask for that reason, as a `never` may be among them.
 */
export const ruleFor = (
  { rules, install }: Pick<Policy, "rules" | "install">,
  tool: Subject,
): Written => {
  const isNever = ({ rule }: Written) => rule === "never";

  const own = Option.map(lineIn(rules ?? {}, tool), (line): Written => ({
    rule: line.rule,
    by: RuledBy.cases.AgentFile.make(line),
  }));

  if (install === "unreadable") {
    return Option.getOrElse(Option.filter(own, isNever), () => ({
      rule: "ask",
      by: RuledBy.cases.InstallUnreadable.make({}),
    }));
  }

  const shared = Option.map(lineIn(install, tool), (line): Written => ({
    rule: line.rule,
    by: RuledBy.cases.InstallFile.make(line),
  }));

  return Option.filter(shared, isNever).pipe(
    Option.orElse(() => own),
    Option.orElse(() => shared),
    Option.getOrElse((): Written => ({ rule: "allow", by: RuledBy.cases.Default.make({}) })),
  );
};

/** A tool's rule, and what it is made of. */
export interface ToolRule extends Written {
  /** The tool's own line in the agent's file. */
  readonly own: Rule | undefined;
  /** The rule it has, or would have, without that line. */
  readonly inherited: Rule;
}

export const toolRuleOf = (
  { rules = {}, install }: Pick<Policy, "rules" | "install">,
  tool: Subject,
): ToolRule => ({
  ...ruleFor({ rules, install }, tool),
  own: Option.getOrUndefined(Record.get(rules, tool.name)),
  inherited: ruleFor({ rules: Record.remove(rules, tool.name), install }, tool).rule,
});

/** An agent's rule for all of a connection's tools at once. */
export interface ConnectionRule extends ToolRule {
  /** The key of its line, `linear__*`. */
  readonly key: string;
  /** The rule for those that only read, which a line that asks doesn't cover. */
  readonly reading: Rule;
}

/**
 * The rule for the tools of `connection` that change something outside and have no line of their own, and
 * for those that only read.
 */
export const connectionRuleOf = (
  policy: Pick<Policy, "rules" | "install">,
  connection: string,
): ConnectionRule => {
  const key = `${toolPrefix(connection)}*`;

  return {
    key,
    ...toolRuleOf(policy, { name: key, changes: true, serves: false }),
    // By the name of no tool, as the line's own key would match it whatever it says.
    reading: ruleFor(policy, { name: toolPrefix(connection), changes: false, serves: false }).rule,
  };
};

/** Of the calls of one tool in one turn, each this many asks whether to go on. */
export const askEvery = 10;

/**
 * What the `nth` call of `tool` in its turn does. `ask-after-outside` asks in a thread that holds outside text, and
 * runs in any other. Of the calls that would run and change something outside, every 10th asks, so an agent that
 * repeats itself stops for you.
 */
export const decide = (policy: Policy, tool: Subject, nth: number): Ruling => {
  const { rule, by } = ruleFor(policy, tool);

  if (rule === "ask" || rule === "never") {
    return { rule, by };
  }

  if (rule === "ask-after-outside" && policy.outside) {
    return { rule: "ask", by };
  }

  return tool.changes && nth % askEvery === 0
    ? { rule: "ask", by: RuledBy.cases.ManyCalls.make({ count: nth }) }
    : { rule: "allow", by };
};
