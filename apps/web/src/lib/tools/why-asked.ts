import type { Approval } from "@goodbots/domain/approval";
import type { Rule } from "@goodbots/domain/rule";
import { RuledBy } from "@goodbots/domain/rule";
import { readable } from "#lib/text/agent-text.ts";

/** What a line that asks after outside text adds: it asks only then. */
const after = (rule: Rule) =>
  rule === "ask-after-outside" ? ", and this thread has read outside text" : "";

/** Why a link a page gave is one to look at. */
const tells = "Following it can tell that site what the agent read.";

/** What made a call ask you first, as a sentence. */
const reasonOf = (ruledBy: RuledBy) =>
  RuledBy.match(ruledBy, {
    Default: () => "Asks by default.",
    AgentFile: ({ key, rule }) =>
      `Asks because the agent's file says ${key}: ${rule}${after(rule)}.`,
    InstallFile: ({ key, rule }) =>
      `Asks because goodbots.yaml says ${key}: ${rule}${after(rule)}.`,
    InstallUnreadable: () => "Asks because goodbots.yaml's rules can't be read.",
    NewSite: ({ site, foundOn, redirectedFrom }) =>
      redirectedFrom === undefined
        ? `Asks because ${site} is new to this thread: the link was found ${foundOn === undefined ? "in what a tool read" : `on ${foundOn}`}. ${tells}`
        : `Asks because ${site} is new to this thread: ${redirectedFrom} redirects there. ${tells}`,
    NotInThread: () =>
      "Asks because this address isn't in the thread yet: no message from you or page it read gave it.",
  });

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
