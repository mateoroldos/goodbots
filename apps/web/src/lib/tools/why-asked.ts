import type { Approval } from "@goodbots/domain/approval";
import type { Rule } from "@goodbots/domain/rule";
import { RuledBy } from "@goodbots/domain/rule";
import { readable } from "#lib/text/agent-text.ts";

/** The line of a file that decided: "goodbots.yaml says Forget: ask". */
const lineIn = (file: string, { key, rule }: { readonly key: string; readonly rule: Rule }) =>
  `${file} says ${key}: ${rule}`;

/** What a line that asks after outside text adds to why a call went ahead: it hadn't come to that yet. */
const until = (rule: Rule) =>
  rule === "ask-after-outside" ? ", and this thread had read no outside text" : "";

/** What a line that asks after outside text adds: it asks only then. */
const after = (rule: Rule) =>
  rule === "ask-after-outside" ? ", and this thread has read outside text" : "";

/** Why a link a page gave is one to look at. */
const tells = "Following it can tell that site what the agent read.";

/** What made a call ask you first, as a sentence. */
const reasonOf = (ruledBy: RuledBy) =>
  RuledBy.match(ruledBy, {
    Default: () => "Asks by default.",
    AgentFile: (line) => `Asks because ${lineIn("the agent's file", line)}${after(line.rule)}.`,
    InstallFile: (line) => `Asks because ${lineIn("goodbots.yaml", line)}${after(line.rule)}.`,
    InstallUnreadable: () => "Asks because goodbots.yaml's rules can't be read.",
    ManyCalls: ({ count }) =>
      `Asks because this is the ${count}th time in this turn that the agent uses this tool. It asks at every 10th. If you stop here, this call doesn't run and the agent stops.`,
    NewSite: ({ site, foundOn, redirectedFrom }) =>
      redirectedFrom === undefined
        ? `Asks because ${site} is new to this thread: the link was found ${foundOn === undefined ? "in what a tool read" : `on ${foundOn}`}. ${tells}`
        : `Asks because ${site} is new to this thread: ${redirectedFrom} redirects there. ${tells}`,
    NotInThread: () =>
      "Asks because this address isn't in the thread yet: no message from you or page it read gave it.",
  });

/** What let a call go ahead without asking you, as a sentence. None for what only ever makes a call ask. */
export const whyUnasked = (ruledBy: RuledBy) => {
  const said = RuledBy.match(ruledBy, {
    Default: () => "Allowed by default: no rule covers this tool.",
    AgentFile: (line) => `Allowed because ${lineIn("the agent's file", line)}${until(line.rule)}.`,
    InstallFile: (line) => `Allowed because ${lineIn("goodbots.yaml", line)}${until(line.rule)}.`,
    InstallUnreadable: () => undefined,
    ManyCalls: () => undefined,
    NewSite: () => undefined,
    NotInThread: () => undefined,
  });

  return said && readable(said);
};

/** Whether the reason itself says that the thread has read outside text. */
const saysOutside = (ruledBy: RuledBy) =>
  (RuledBy.guards.NewSite(ruledBy) && ruledBy.redirectedFrom === undefined) ||
  ("rule" in ruledBy && ruledBy.rule === "ask-after-outside");

/** Why a call asks you first, and whether outside text may be what asked for it. None when no rule of goodbots' did. */
export const whyAsked = ({ ruledBy, readOutside }: Pick<Approval, "ruledBy" | "readOutside">) => {
  if (ruledBy === undefined) {
    return undefined;
  }

  const reason = reasonOf(ruledBy);

  return readable(
    readOutside === true && !saysOutside(ruledBy)
      ? `${reason} This thread has read outside text, which may be what asked for this.`
      : reason,
  );
};
