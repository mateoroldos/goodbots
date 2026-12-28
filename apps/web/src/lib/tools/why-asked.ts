import type { Approval } from "@goodbots/domain/approval";
import type { Rule } from "@goodbots/domain/rule";
import { RuledBy } from "@goodbots/domain/rule";
import { heldWords } from "#lib/outside/outside-view.ts";
import type { HeldOutside } from "#lib/outside/outside-view.ts";
import { readable } from "#lib/text/agent-text.ts";

/** The line of a file that decided: "goodbots.yaml says Forget: ask". */
const lineIn = (file: string, { key, rule }: { readonly key: string; readonly rule: Rule }) =>
  `${file} says ${key}: ${rule}`;

/** What a line that asks after outside text adds to why a call went ahead: it hadn't come to that yet. */
const until = (rule: Rule) =>
  rule === "ask-after-outside" ? ", and this thread had read no outside text" : "";

/** Why a line of a file made a call ask. One that asks after outside text says what this thread holds of it. */
const lineAsks = (
  file: string,
  line: { readonly key: string; readonly rule: Rule },
  held: string | undefined,
) =>
  line.rule === "ask-after-outside" && held !== undefined
    ? `Your rule for ${line.key} asks after outside text, and this thread ${held}.`
    : `Asks because ${lineIn(file, line)}.`;

/** Why a link a page gave is one to look at. */
const tells = "Following it can tell that site what the agent read.";

/** What made a call ask you first, as a sentence. */
const reasonOf = (ruledBy: RuledBy, held: string | undefined) =>
  RuledBy.match(ruledBy, {
    Default: () => "Asks by default.",
    AgentFile: (line) => lineAsks("the agent's file", line, held),
    InstallFile: (line) => lineAsks("goodbots.yaml", line, held),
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

/** What the thread holds that the reason itself doesn't say: a line that asks after outside text says it all, a link where it was read. */
const unsaid = (ruledBy: RuledBy, held: HeldOutside): HeldOutside => {
  if ("rule" in ruledBy && ruledBy.rule === "ask-after-outside") {
    return {};
  }

  return RuledBy.guards.NewSite(ruledBy) && ruledBy.redirectedFrom === undefined
    ? { given: held.given }
    : held;
};

/** Why a call asks you first, and what outside text may be what asked for it. None when no rule of goodbots' did. */
export const whyAsked = ({
  ruledBy,
  read,
  given,
}: Pick<Approval, "ruledBy" | "read" | "given">) => {
  if (ruledBy === undefined) {
    return undefined;
  }

  const reason = reasonOf(ruledBy, heldWords({ read, given }));
  const more = heldWords(unsaid(ruledBy, { read, given }));

  return readable(
    more === undefined
      ? reason
      : `${reason} This thread ${more}, which may be what asked for this.`,
  );
};
