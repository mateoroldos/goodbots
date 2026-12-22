import { query } from "$app/server";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import type { Activity } from "@goodbots/domain/activity";
import { Action, Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { ApprovalId } from "@goodbots/domain/approval";
import { Requester } from "@goodbots/domain/approval";
import { Array, DateTime, Effect, Option } from "effect";
import type { CallLine } from "#lib/approvals/call-view.ts";
import { callLine } from "#lib/approvals/call-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
import { whyAsked } from "#lib/tools/labels.ts";

/** One entry of the activity, as a sentence. */
export interface Line {
  readonly id: string;
  readonly text: string;
  /** The call the sentence ends with, when it is about one. */
  readonly call?: CallLine | undefined;
  /** What made a call ask you, when goodbots' rules did. */
  readonly why?: string | undefined;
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
        log.latest(shown),
        Projects.Service.use((projects) => projects.list),
        Threads.Service.use((threads) => threads.list),
      ]);

      const nameOf = (agentId: AgentId) =>
        agents.get(agentId).pipe(
          Effect.map(({ agent }) => agent.name),
          Effect.orElseSucceed(() => `${agentId} (renamed or removed)`),
        );

      const whoOf = (actor: Actor) =>
        Actor.match(actor, {
          You: () => Effect.succeed("You"),
          Agent: ({ agentId }) => nameOf(agentId),
          Outside: ({ client }) => Effect.succeed(client),
        });

      const callOf = (approvalId: ApprovalId) =>
        approvals.get(approvalId).pipe(
          Effect.map(({ call, requester, projectId, ruledBy }) => ({
            call: callLine(
              { call, isOutside: Requester.guards.Outside(requester), ruledBy },
              { project: projects.find(({ id }) => id === projectId), memory: undefined },
            ),
            why: ruledBy && readable(whyAsked(ruledBy)),
          })),
          Effect.orElseSucceed(() => ({ call: undefined, why: undefined })),
        );

      const lineOf = (entry: Activity): Effect.Effect<Line> =>
        Effect.gen(function* () {
          const who = yield* whoOf(entry.actor);

          // A memory's project, when it has one: its words stay out of the log, so deleting it leaves none.
          const where =
            entry.projectId === undefined ? "" : ` in ${titleOf(projects, entry.projectId)}`;

          const said = yield* Action.match(entry.action, {
            ProjectCreated: ({ projectId }) =>
              Effect.succeed({ text: `${who} created ${titleOf(projects, projectId)}.` }),
            ProjectStatusSet: ({ projectId, status }) =>
              Effect.succeed({
                text: `${who} set ${titleOf(projects, projectId)}'s status: ${status}`,
              }),
            ApprovalRequested: ({ approvalId }) =>
              Effect.map(callOf(approvalId), ({ call, why }) => ({
                text: `${who} asked you first`,
                call,
                why,
              })),
            ApprovalDecided: ({ approvalId, decision }) =>
              Effect.map(callOf(approvalId), ({ call }) => ({
                text: `${who} ${decision}`,
                call,
              })),
            ThreadStarted: ({ threadId }) =>
              Effect.succeed({ text: `${who} started ${titleOf(threads, threadId)}.` }),
            ThreadNamed: ({ title }) =>
              Effect.succeed({ text: `${who} named a thread "${title}".` }),
            AgentRestored: ({ agentId, restored }) =>
              Effect.map(nameOf(agentId), (name) => ({
                text: `${who} restored ${name} to version ${restored.slice(0, 7)}.`,
              })),
            MemoryRemembered: () =>
              Effect.succeed({ text: `${who} remembered something${where}.` }),
            MemoryEdited: () => Effect.succeed({ text: `${who} changed a memory${where}.` }),
            MemoryForgotten: () => Effect.succeed({ text: `${who} forgot a memory${where}.` }),
            MemoryUnforgotten: () =>
              Effect.succeed({ text: `${who} brought back a forgotten memory${where}.` }),
            MemoryDeleted: () =>
              Effect.succeed({ text: `${who} deleted a memory for good${where}.` }),
          });

          return {
            id: entry.id,
            ...said,
            text: readable(said.text),
            at: DateTime.formatIso(entry.createdAt),
          };
        });

      return yield* Effect.forEach(entries, lineOf);
    }),
  ),
);
