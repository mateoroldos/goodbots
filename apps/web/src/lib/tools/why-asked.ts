import type { Rule } from "@goodbots/domain/rule";
import { RuledBy } from "@goodbots/domain/rule";

/** What a line that asks after outside text adds: it asks only then. */
const after = (rule: Rule) =>
  rule === "ask-after-outside" ? ", and this thread has read outside text" : "";

/** What made a call ask you first, as a sentence. */
export const whyAsked = (ruledBy: RuledBy) =>
  RuledBy.match(ruledBy, {
    Default: () => "Asks by default.",
    AgentFile: ({ key, rule }) =>
      `Asks because the agent's file says ${key}: ${rule}${after(rule)}.`,
    InstallFile: ({ key, rule }) =>
      `Asks because goodbots.yaml says ${key}: ${rule}${after(rule)}.`,
    InstallUnreadable: () => "Asks because goodbots.yaml's rules can't be read.",
    NewSite: ({ site, foundOn, redirectedFrom }) =>
      redirectedFrom === undefined
        ? `Asks because ${site} is new to this thread: the link was found ${foundOn === undefined ? "in what a tool read" : `on ${foundOn}`}.`
        : `Asks because ${site} is new to this thread: ${redirectedFrom} redirects there.`,
    NotInThread: () =>
      "Asks because this address isn't in the thread yet: no message from you or page it read gave it.",
  });
