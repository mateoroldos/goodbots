import { query } from "$app/server";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import type { Activity } from "@goodbots/domain/activity";
import { Action, Actor } from "@goodbots/domain/activity";
import type { ApprovalId } from "@goodbots/domain/approval";
import { Requester } from "@goodbots/domain/approval";
import { Array, DateTime, Effect, Option, Schema } from "effect";
import { agentName } from "#lib/agents/agent-name.ts";
import type { CallLine } from "#lib/tools/call-view.ts";
import { callLine } from "#lib/tools/call-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
import { whyAsked } from "#lib/tools/why-asked.ts";

/** One entry of the activity, as a sentence: who, and what they did. */
export interface ActivityLine {
  readonly id: string;
  readonly who: string;
  readonly did: string;
  /** The call the sentence ends with, when it is about one. */
  readonly call?: CallLine | undefined;
  /** What made a call ask you, when goodbots' rules did. */
  readonly why?: string | undefined;
  /** It asked you, and still waits. */
  readonly needsYou?: boolean;
  /** The project it happened in. */
  readonly project: string | undefined;
  readonly at: string;
}

/** The title of the project or thread with this id, or a stand-in once it is gone. */
const titleOf = (all: ReadonlyArray<{ id: string; title: string }>, id: string) =>
  Option.match(
    Array.findFirst(all, (item) => item.id === id),
    { onNone: () => "one that's gone", onSome: ({ title }) => title },
  );

/** The latest `count` changes in your install, newest first, each said the way you would, and whether there are older ones. */
export const activity = query(
  Schema.toStandardSchemaV1(Schema.Int.check(Schema.isGreaterThan(0))),
  (count) =>
    CoreRuntime.run(
      Effect.gen(function* () {
        const log = yield* ActivityLog.Service;
        const approvals = yield* Approvals.Service;

        const [entries, agents, projects, threads] = yield* Effect.all([
          log.latest(count + 1),
          Agents.Service.use((agents) => agents.list),
          Projects.Service.use((projects) => projects.list),
          Threads.Service.use((threads) => threads.list),
        ]);

        const whoOf = (actor: Actor) =>
          Actor.match(actor, {
            You: () => "You",
            Agent: ({ agentId }) => agentName(agents, agentId),
            Outside: ({ client }) => client,
          });

        const callOf = (approvalId: ApprovalId) =>
          approvals.get(approvalId).pipe(
            Effect.map(({ call, requester, projectId, ruledBy, status }) => ({
              call: callLine(
                { call, isOutside: Requester.guards.Outside(requester), ruledBy },
                { project: projects.find(({ id }) => id === projectId), memory: undefined },
              ),
              why: ruledBy && readable(whyAsked(ruledBy)),
              needsYou: status === "pending",
            })),
            Effect.orElseSucceed(() => ({ call: undefined, why: undefined, needsYou: false })),
          );

        const lineOf = (entry: Activity): Effect.Effect<ActivityLine> =>
          Effect.gen(function* () {
            const said = yield* Action.match(entry.action, {
              ProjectCreated: ({ projectId }) =>
                Effect.succeed({ did: `created ${titleOf(projects, projectId)}` }),
              ProjectStatusSet: ({ status }) =>
                Effect.succeed({ did: `set the status: ${status}` }),
              ApprovalRequested: ({ approvalId }) =>
                Effect.map(callOf(approvalId), (asked) => ({ did: "asked you first", ...asked })),
              ApprovalDecided: ({ approvalId, decision }) =>
                Effect.map(callOf(approvalId), ({ call }) => ({ did: decision, call })),
              ThreadStarted: ({ threadId }) =>
                Effect.succeed({ did: `started ${titleOf(threads, threadId)}` }),
              ThreadNamed: ({ title }) => Effect.succeed({ did: `named a thread "${title}"` }),
              AgentRestored: ({ agentId, restored }) =>
                Effect.succeed({
                  did: `restored ${agentName(agents, agentId)} to version ${restored.slice(0, 7)}`,
                }),
              // A memory's words stay out of the log, so deleting it leaves none.
              MemoryRemembered: () => Effect.succeed({ did: "remembered something" }),
              MemoryEdited: () => Effect.succeed({ did: "changed a memory" }),
              MemoryForgotten: () => Effect.succeed({ did: "forgot a memory" }),
              MemoryUnforgotten: () => Effect.succeed({ did: "brought back a forgotten memory" }),
              MemoryDeleted: () => Effect.succeed({ did: "deleted a memory for good" }),
            });

            // A project's own entry names it already.
            const project = Action.guards.ProjectCreated(entry.action)
              ? undefined
              : entry.projectId;

            return {
              id: entry.id,
              ...said,
              who: readable(whoOf(entry.actor)),
              did: readable(said.did),
              project: project && readable(titleOf(projects, project)),
              at: DateTime.formatIso(entry.createdAt),
            };
          });

        return {
          lines: yield* Effect.forEach(Array.take(entries, count), lineOf),
          hasMore: entries.length > count,
        };
      }),
    ),
);

/** How many things changed at a time or after it. */
export const countSince = query(Schema.toStandardSchemaV1(Schema.DateTimeUtcFromString), (time) =>
  CoreRuntime.run(ActivityLog.Service.use((log) => log.countSince(time))),
);
