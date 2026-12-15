import { Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { Rules } from "@goodbots/domain/rule";
import { ProjectNotFound, ProjectStatus } from "@goodbots/domain/project";
import type { ProjectId } from "@goodbots/domain/project";
import { Text } from "@goodbots/domain/text";
import { Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { Projects } from "../projects/projects.ts";
import { ToolRules } from "./tool-rules.ts";

/** A tool's failure goes back to the model as its result, so the model can try again or say what went wrong. */
export const SetProjectStatus = Tool.make("SetProjectStatus", {
  description:
    "Sets the one sentence that says where this thread's project stands. Set it when the project moves forward or gets stuck.",
  parameters: Schema.Struct({
    status: ProjectStatus,
  }),
  success: Text,
  failure: ProjectNotFound,
  failureMode: "return",
  // It acts inside goodbots only, so it runs without asking unless the agent's rules say otherwise.
}).annotate(Tool.OpenWorld, false);

/** goodbots' own tools for a thread in a project, ready to run, acting on `projectId` as `agentId` by its `rules`. */
export const forProject = (projectId: ProjectId, agentId: AgentId, rules: Rules | undefined) => {
  const toolkit = Toolkit.make(ToolRules.apply(SetProjectStatus, rules));

  return toolkit.pipe(
    Effect.provide(
      toolkit.toLayer(
        Effect.gen(function* () {
          const projects = yield* Projects.Service;

          return {
            SetProjectStatus: ({ status }) =>
              projects
                .setStatus(projectId, status, Actor.cases.Agent.make({ agentId }))
                .pipe(Effect.map((project) => project.status)),
          };
        }),
      ),
    ),
  );
};

export * as ProjectTools from "./project-tools.ts";
