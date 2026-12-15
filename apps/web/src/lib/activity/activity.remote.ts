import { query } from "$app/server";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import type { Activity } from "@goodbots/domain/activity";
import { Action, Actor } from "@goodbots/domain/activity";
import type { ApprovalId } from "@goodbots/domain/approval";
import { Array, DateTime, Effect, Option } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { labelOf } from "#lib/tools/labels.ts";

/** One entry of the activity, as a sentence. */
export interface Line {
  readonly id: string;
  readonly text: string;
  readonly at: string;
}

/** How many entries the page shows. */
const shown = 20;

/** The title of the project or thread with this id, or a stand-in once it is gone. */
const titleOf = (all: ReadonlyArray<{ id: string; title: string }>, id: string) =>
  Option.match(
    Array.findFirst(all, (item) => item.id === id),
    { onNone: () => "one that's gone", onSome: ({ title }) => title },
  );

/** The latest changes in your install, newest first, each said the way you would. */
export const recentActivity = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const log = yield* ActivityLog.Service;
      const agents = yield* Agents.Service;
      const approvals = yield* Approvals.Service;

      const [entries, projects, threads] = yield* Effect.all([
        log.list,
        Projects.Service.use((projects) => projects.list),
        Threads.Service.use((threads) => threads.list),
      ]);

      const whoOf = (actor: Actor) =>
        Actor.match(actor, {
          You: () => Effect.succeed("You"),
          Agent: ({ agentId }) =>
            agents.get(agentId).pipe(
              Effect.map(({ agent }) => agent.name),
              Effect.orElseSucceed(() => "An agent no longer in the workspace"),
            ),
          Outside: ({ client }) => Effect.succeed(client),
        });

      const callOf = (approvalId: ApprovalId) =>
        approvals.get(approvalId).pipe(
          Effect.map(({ call }) => labelOf(call)),
          Effect.orElseSucceed(() => "a call"),
        );

      const lineOf = (entry: Activity) =>
        Effect.gen(function* () {
          const who = yield* whoOf(entry.actor);

          const text = yield* Action.match(entry.action, {
            ProjectCreated: ({ projectId }) =>
              Effect.succeed(`${who} created ${titleOf(projects, projectId)}.`),
            ProjectStatusSet: ({ projectId, status }) =>
              Effect.succeed(`${who} set ${titleOf(projects, projectId)}'s status: ${status}`),
            ApprovalRequested: ({ approvalId }) =>
              Effect.map(callOf(approvalId), (call) => `${who} asked you first: ${call}`),
            ApprovalDecided: ({ approvalId, decision }) =>
              Effect.map(callOf(approvalId), (call) => `${who} ${decision}: ${call}`),
            ThreadStarted: ({ threadId }) =>
              Effect.succeed(`${who} started ${titleOf(threads, threadId)}.`),
          });

          return { id: entry.id, text, at: DateTime.formatIso(entry.createdAt) } satisfies Line;
        });

      return yield* Effect.forEach(Array.take(entries, shown), lineOf);
    }),
  ),
);
