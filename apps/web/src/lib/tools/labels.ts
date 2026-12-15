import { ProjectTools } from "@goodbots/core/project-tools";
import type { ToolCallPart } from "@goodbots/domain/message";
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
    Match.orElse(() => name),
  );
