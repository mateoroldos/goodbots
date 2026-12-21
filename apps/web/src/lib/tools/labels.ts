import { ProjectTools } from "@goodbots/core/project-tools";
import { ResultTools } from "@goodbots/core/result-tools";
import { WebTools } from "@goodbots/core/web-tools";
import type { ToolCallPart } from "@goodbots/domain/message";
import { RuledBy } from "@goodbots/domain/rule";
import { Match, Option, Schema } from "effect";

/** A tool call as you'd say it, in a reply or an approval. A tool without its own label shows its name. */
export const labelOf = ({ name, params }: Pick<ToolCallPart, "name" | "params">) =>
  Match.value(name).pipe(
    Match.when(ProjectTools.SetProjectStatus.name, () =>
      // Params the tool refuses, a blank status among them, read as no status.
      Option.match(
        Schema.decodeUnknownOption(ProjectTools.SetProjectStatus.parametersSchema)(params),
        {
          onNone: () => "Set the project's status",
          onSome: ({ status }) => `Set the project's status: ${status}`,
        },
      ),
    ),
    Match.when(ResultTools.ReadResult.name, () => "Read more of a long result"),
    Match.when(WebTools.WebFetch.name, () =>
      // The whole address, never shortened: it is what you approve.
      Option.match(Schema.decodeUnknownOption(WebTools.WebFetch.parametersSchema)(params), {
        onNone: () => "Read a web page",
        onSome: ({ url }) => `Read a web page: ${url}`,
      }),
    ),
    Match.orElse(() => name),
  );

/** What approving a call does, on its button: a page's link on a new site allows the site. */
export const approveLabel = (ruledBy: RuledBy | undefined) =>
  ruledBy !== undefined && RuledBy.guards.NewSite(ruledBy)
    ? `Allow ${ruledBy.site} for this thread`
    : "Approve";

/** What made a call ask you first, as a sentence. */
export const whyAsked = (ruledBy: RuledBy) =>
  RuledBy.match(ruledBy, {
    Default: () => "Asks by default, as it acts outside goodbots.",
    AgentFile: ({ key, rule }) => `Asks because the agent's file says ${key}: ${rule}.`,
    InstallFile: ({ key, rule }) => `Asks because goodbots.yaml says ${key}: ${rule}.`,
    InstallUnreadable: () => "Asks because goodbots.yaml's rules can't be read.",
    ReadOutside: () => "Asks because the turn holds text from the web, though a rule allows it.",
    NewSite: ({ site, foundOn, redirectedFrom }) =>
      redirectedFrom === undefined
        ? `Asks because ${site} is new to this thread: the link was found ${foundOn === undefined ? "in what a tool read" : `on ${foundOn}`}.`
        : `Asks because ${site} is new to this thread: ${redirectedFrom} redirects there.`,
    NotInThread: () =>
      "Asks because this address isn't in the thread yet: no message from you or page it read gave it.",
  });
