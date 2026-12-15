import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import { ProjectNotFound } from "@goodbots/domain/project";
import type { ProjectId } from "@goodbots/domain/project";
import { Text } from "@goodbots/domain/text";
import { Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ProjectStore } from "../projects/project-store.ts";

/** A tool's failure goes back to the model as its result, so the model can try again or say what went wrong. */
export const SetProjectStatus = Tool.make("SetProjectStatus", {
  description:
    "Sets the one sentence that says where this thread's project stands. Set it when the project moves forward or gets stuck.",
  parameters: Schema.Struct({
    status: Text.annotate({
      description: "One sentence, such as: Flights booked for two of three.",
    }),
  }),
  success: Text,
  failure: ProjectNotFound,
  failureMode: "return",
});

/** goodbots' own tools for a thread in a project. */
export const toolkit = Toolkit.make(SetProjectStatus);

/** The tools, ready to run, acting on `projectId` as `agentId`. */
export const forProject = (projectId: ProjectId, agentId: AgentId) =>
  toolkit.pipe(
    Effect.provide(
      toolkit.toLayer(
        Effect.gen(function* () {
          const projects = yield* ProjectStore.Service;
          const random = yield* SecureRandom;

          return {
            SetProjectStatus: ({ status }) =>
              Effect.gen(function* () {
                const by = {
                  activityId: ActivityId.fromUuid(yield* random.uuidV7()),
                  actor: Actor.cases.Agent.make({ agentId }),
                };

                const project = yield* projects.setStatus(projectId, status, by);

                return project.status;
              }),
          };
        }),
      ),
    ),
  );

export * as ProjectTools from "./project-tools.ts";
