import { Actor } from "@goodbots/domain/activity";
import type { Policy } from "@goodbots/domain/rule";
import { ProjectNotFound, ProjectStatus } from "@goodbots/domain/project";
import type { ProjectId } from "@goodbots/domain/project";
import { Text } from "@goodbots/domain/text";
import type { Thread } from "@goodbots/domain/thread";
import { Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { Projects } from "../projects/projects.ts";
import { ThreadStore } from "../threads/thread-store.ts";
import { OutsideOrigins } from "./origins.ts";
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

/** goodbots' own tools for a thread in a project, as its agent may use them under `policy`. */
export const toolkit = (policy: Policy) => Toolkit.make(ToolRules.apply(SetProjectStatus, policy));

/** Runs them on `projectId`, the project of `thread`, as its agent. */
export const handlers = (projectId: ProjectId, thread: Thread) =>
  Toolkit.make(SetProjectStatus).toLayer(
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const store = yield* ThreadStore.Service;
      const actor = Actor.cases.Agent.make({ agentId: thread.agentId });

      return {
        SetProjectStatus: ({ status }) =>
          Effect.flatMap(OutsideOrigins.ofThread(store, thread), (origins) =>
            projects.setStatus(projectId, status, origins, actor),
          ).pipe(Effect.map((project) => project.status)),
      };
    }),
  );

export * as ProjectTools from "./project-tools.ts";
