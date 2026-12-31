import { Actor } from "@goodbots/domain/activity";
import type { Policy } from "@goodbots/domain/rule";
import { ProjectNotFound, ProjectStatus } from "@goodbots/domain/project";
import type { ProjectId } from "@goodbots/domain/project";
import { Text } from "@goodbots/domain/text";
import type { Thread } from "@goodbots/domain/thread";
import type { TurnId } from "@goodbots/domain/turn";
import { DateTime, Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { Projects } from "../projects/projects.ts";
import { ThreadStore } from "../threads/thread-store.ts";
import { OutsideOrigins } from "./origins.ts";
import { ToolRules } from "./tool-rules.ts";

/** A tool's failure goes back to the model as its result, so the model can try again or say what went wrong. */
export const SetProjectStatus = Tool.make(Projects.statusTool, {
  description:
    "Sets the one sentence that says where this thread's project stands. Set it when the project moves forward or gets stuck. Remember a date or a decision too: the next status replaces this one.",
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

/**
 * Runs them on `projectId`, the project of `thread`, as its agent, in the turn `turnId`, which a status keeps. A call
 * you approved was made at `askedAt`: that is when its status was written, not when it runs.
 */
export const handlers = (
  projectId: ProjectId,
  thread: Thread,
  turnId: TurnId,
  askedAt?: DateTime.Utc,
) =>
  Toolkit.make(SetProjectStatus).toLayer(
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const store = yield* ThreadStore.Service;
      const by = Actor.cases.Agent.make({ agentId: thread.agentId });

      return {
        SetProjectStatus: ({ status }) =>
          Effect.gen(function* () {
            const origins = yield* OutsideOrigins.ofThread(store, thread);
            const at = askedAt ?? (yield* DateTime.now);
            const writing = { by, at, threadId: thread.id, turnId };

            return (yield* projects.setStatus(projectId, status, origins, writing)).status;
          }),
      };
    }),
  );

export * as ProjectTools from "./project-tools.ts";
