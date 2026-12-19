import { ProjectTools } from "@goodbots/core/project-tools";
import { ResultTools } from "@goodbots/core/result-tools";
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
    Match.orElse(() => name),
  );

/** What made a call ask you first, as a sentence. */
export const whyAsked = (ruledBy: RuledBy) =>
  RuledBy.match(ruledBy, {
    Default: () => "Asks by default, as it acts outside goodbots.",
    AgentFile: ({ key, rule }) => `Asks because the agent's file says ${key}: ${rule}.`,
    InstallFile: ({ key, rule }) => `Asks because goodbots.yaml says ${key}: ${rule}.`,
    InstallUnreadable: () => "Asks because goodbots.yaml's rules can't be read.",
    ReadOutside: () => "Asks because the turn holds text from the web, though a rule allows it.",
  });
