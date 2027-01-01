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
import type { LinkChange } from "@goodbots/domain/link";
import type { Project, ProjectId } from "@goodbots/domain/project";
import type { ScheduleChange } from "@goodbots/domain/schedule";
import type { TaskChange } from "@goodbots/domain/task";
import type { ThreadId } from "@goodbots/domain/thread";
import { Array, DateTime, Effect, Number, Option, Schema } from "effect";
import { actorName } from "#lib/agents/actor-name.ts";
import { agentName } from "#lib/agents/agent-name.ts";
import { decisionWords } from "#lib/approvals/decision-words.ts";
import { channelName } from "#lib/channels/channel-name.ts";
import type { CallLine } from "#lib/tools/call-view.ts";
import { callLine } from "#lib/tools/call-view.ts";
import { providerName } from "#lib/models/provider-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
import { stageWords } from "#lib/tasks/stage-words.ts";
import { whyAsked, whyUnasked } from "#lib/tools/why-asked.ts";

/** One entry of the activity, as a sentence: who, and what they did. */
export interface ActivityLine {
  readonly id: string;
  readonly who: string;
  readonly did: string;
  /** The thread or project the sentence ends with. */
  readonly about?:
    | { readonly kind: "thread" | "project"; readonly id: string; readonly title: string }
    | undefined;
  /** The call the sentence ends with, when it is about one. */
  readonly call?: CallLine | undefined;
  /** What made a call ask you, or let it run without. */
  readonly why?: string | undefined;
  /** The thread it happened in, when the sentence doesn't show the whole of it. */
  readonly thread?: { readonly id: string; readonly title: string } | undefined;
  /** It asked you, and still waits. */
  readonly needsYou?: boolean;
  /** The project it happened in. */
  readonly project: { readonly id: string; readonly title: string } | undefined;
  readonly at: string;
}

const scheduleWords: Record<ScheduleChange, string> = {
  added: "added",
  changed: "changed",
  undone: "undid a change to",
  paused: "paused",
  resumed: "resumed",
  ended: "ended",
  broughtBack: "brought back",
};

/** What was done to a task, and to a link. */
const boardWords: Record<TaskChange | LinkChange, string> = {
  added: "added",
  renamed: "renamed",
  moved: "moved",
  removed: "removed",
  broughtBack: "brought back",
  undone: "undid a change to",
};

/** What stands for the title of a project or thread once it is gone. */
const gone = "one that's gone";

/** The title of the project with this id, or a stand-in once it is gone. */
const titleOf = (projects: ReadonlyArray<Project>, id: ProjectId) =>
  Option.match(
    Array.findFirst(projects, (project) => project.id === id),
    { onNone: () => gone, onSome: ({ title }) => title },
  );

/**
 * The latest `count` changes in your install, newest first, each said the way you would, and whether there are older
 * ones; or only those agents started without asking you.
 */
export const activity = query(
  Schema.toStandardSchemaV1(
    Schema.Struct({
      count: Schema.Int.check(Schema.isGreaterThan(0)),
      unasked: Schema.Boolean,
    }),
  ),
  ({ count, unasked }) =>
    CoreRuntime.run(
      Effect.gen(function* () {
        const log = yield* ActivityLog.Service;
        const approvals = yield* Approvals.Service;
        const threads = yield* Threads.Service;

        const [entries, agents, projects] = yield* Effect.all([
          log.latest(count + 1, unasked ? "ChangeStartedUnasked" : undefined),
          Agents.Service.use((agents) => agents.list),
          Projects.Service.use((projects) => projects.list),
        ]);

        const threadTitle = (id: ThreadId) =>
          threads.get(id).pipe(
            Effect.map(({ title }) => title),
            Effect.orElseSucceed(() => gone),
          );

        const threadOf = (id: ThreadId) =>
          Effect.map(threadTitle(id), (title) => ({ id, title: readable(title) }));

        const callOf = (approvalId: ApprovalId) =>
          approvals.get(approvalId).pipe(
            Effect.bindTo("approval"),
            Effect.bind("thread", ({ approval: { requester } }) =>
              Requester.guards.Agent(requester)
                ? threadOf(requester.threadId)
                : Effect.succeed(undefined),
            ),
            Effect.map(({ approval, thread }) => ({
              call: callLine(
                { ...approval, isOutside: Requester.guards.Outside(approval.requester) },
                {
                  project: projects.find(({ id }) => id === approval.projectId),
                  memory: undefined,
                  schedule: undefined,
                },
              ),
              why: whyAsked(approval),
              needsYou: approval.status === "pending",
              isStop: Threads.isStop(approval),
              thread,
            })),
            Effect.orElseSucceed(() => ({
              call: undefined,
              why: undefined,
              needsYou: false,
              isStop: false,
              thread: undefined,
            })),
          );

        const lineOf = (entry: Activity): Effect.Effect<ActivityLine> =>
          Effect.gen(function* () {
            const said = yield* Action.match(entry.action, {
              ProjectCreated: ({ projectId }) =>
                Effect.succeed({
                  did: "created",
                  about: {
                    kind: "project" as const,
                    id: projectId,
                    title: readable(titleOf(projects, projectId)),
                  },
                }),
              ProjectStatusSet: ({ status }) =>
                Effect.succeed({ did: `set the status: ${status}` }),
              ProjectStatusSetAgain: ({ status }) =>
                Effect.succeed({ did: `set the same status again: ${status}` }),
              ProjectStatusChecked: ({ status }) =>
                Effect.succeed({ did: `said the status is correct: ${status}` }),
              ProjectStatusUnchecked: ({ status }) =>
                Effect.succeed({ did: `took back “It’s correct” for the status: ${status}` }),
              ApprovalRequested: ({ approvalId }) =>
                Effect.map(callOf(approvalId), ({ call, why, needsYou, thread }) => ({
                  did: "asked you first",
                  call,
                  why,
                  needsYou,
                  thread,
                })),
              ApprovalDecided: ({ approvalId, decision }) =>
                Effect.map(callOf(approvalId), ({ call, isStop, thread }) => ({
                  did: isStop ? "stopped the agent at" : decisionWords[decision].toLowerCase(),
                  call,
                  thread,
                })),
              ThreadStarted: ({ threadId }) =>
                Effect.map(threadOf(threadId), (thread) => ({
                  did: "started",
                  about: { kind: "thread" as const, ...thread },
                })),
              ChangeStartedUnasked: ({ threadId, call, by }) =>
                Effect.map(threadOf(threadId), (thread) => ({
                  did: "went ahead without asking",
                  call: callLine(
                    { call, isOutside: false },
                    { project: undefined, memory: undefined, schedule: undefined },
                  ),
                  why: whyUnasked(by),
                  thread,
                })),
              ThreadNamed: ({ threadId, title }) =>
                Effect.succeed({
                  did: "named a thread",
                  about: { kind: "thread" as const, id: threadId, title: readable(title) },
                }),
              AgentRestored: ({ agentId, restored }) =>
                Effect.succeed({
                  did: `restored ${agentName(agents, agentId)} to version ${restored.slice(0, 7)}`,
                }),
              AgentCreated: ({ agentId }) =>
                Effect.succeed({ did: `created ${agentName(agents, agentId)}` }),
              AgentEdited: ({ agentId }) =>
                Effect.succeed({
                  did: Actor.guards.Agent(entry.actor)
                    ? "changed its own instructions"
                    : `edited ${agentName(agents, agentId)}`,
                }),
              ConnectionChanged: ({ connectionId, change }) =>
                Effect.succeed({ did: `${change} the connection ${connectionId}` }),
              ModelChosen: ({ model }) => Effect.succeed({ did: `chose ${model} for your agents` }),
              TimezoneSet: ({ timezone, from }) =>
                Effect.succeed({
                  did: `set the time zone to ${DateTime.zoneToString(timezone)}${from === "browser" ? ", from your browser" : ""}`,
                }),
              ModelKeySaved: ({ provider }) =>
                Effect.succeed({ did: `saved a key for ${providerName(provider)}` }),
              ModelKeyRemoved: ({ provider }) =>
                Effect.succeed({ did: `removed the key for ${providerName(provider)}` }),
              ConnectionSignedIn: ({ connectionId }) =>
                Effect.succeed({ did: `signed goodbots in to ${connectionId}` }),
              ConnectionSignedOut: ({ connectionId }) =>
                Effect.succeed({ did: `signed goodbots out of ${connectionId}` }),
              DeviceSignedIn: ({ name }) => Effect.succeed({ did: `signed in ${name}` }),
              DeviceSignedOut: ({ name }) => Effect.succeed({ did: `signed out ${name}` }),
              PasskeyAdded: ({ name }) => Effect.succeed({ did: `added a passkey in ${name}` }),
              PasskeyRemoved: ({ name }) =>
                Effect.succeed({ did: `removed the passkey added in ${name}` }),
              ChannelLinked: ({ channelId, name }) =>
                Effect.succeed({ did: `linked ${channelName(channelId)} to ${name}` }),
              ChannelUnlinked: ({ channelId }) =>
                Effect.succeed({ did: `unlinked ${channelName(channelId)}` }),
              // A memory's words stay out of the log, so deleting it leaves none.
              MemoryRemembered: () => Effect.succeed({ did: "remembered something" }),
              MemoryEdited: () => Effect.succeed({ did: "changed a memory" }),
              MemoryForgotten: () => Effect.succeed({ did: "forgot a memory" }),
              MemoryUnforgotten: () => Effect.succeed({ did: "brought back a forgotten memory" }),
              MemoryChecked: () => Effect.succeed({ did: "said a memory is correct" }),
              MemoryUnchecked: () =>
                Effect.succeed({ did: "took back “It’s correct” for a memory" }),
              MemoryDeleted: () => Effect.succeed({ did: "deleted a memory for good" }),
              FileDeleted: ({ name, threadId }) =>
                Effect.map(
                  threadId === undefined ? Effect.succeed(undefined) : threadOf(threadId),
                  (thread) => ({ did: `deleted ${name} for good`, thread }),
                ),
              ScheduleChanged: ({ change, title }) =>
                Effect.succeed({ did: `${scheduleWords[change]} the schedule ${title}` }),
              LinkChanged: ({ change, title }) =>
                Effect.succeed({ did: `${boardWords[change]} the link ${title}` }),
              TaskChanged: ({ change, title, stage }) =>
                Effect.succeed({
                  did: `${boardWords[change]} the task ${title}${change === "moved" ? ` to ${stageWords[stage]}` : ""}`,
                }),
            });

            // A project's own entry names it already.
            const project = Action.guards.ProjectCreated(entry.action)
              ? undefined
              : entry.projectId;

            return {
              id: entry.id,
              ...said,
              who: readable(actorName(agents, entry.actor)),
              did: readable(said.did),
              project: project && { id: project, title: readable(titleOf(projects, project)) },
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

/** How often agents went ahead without asking you, at a time or after it, and which, by name. */
export const unaskedSince = query(Schema.toStandardSchemaV1(Schema.DateTimeUtcFromString), (time) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const counts = yield* ActivityLog.Service.use((log) => log.unaskedSince(time));
      const agents = yield* Agents.Service.use((agents) => agents.list);

      return {
        count: Number.sumAll(Array.map(counts, ({ count }) => count)),
        who: Array.map(counts, ({ actor }) => readable(actorName(agents, actor))),
      };
    }),
  ),
);

/** How many things changed at a time or after it. */
export const countSince = query(Schema.toStandardSchemaV1(Schema.DateTimeUtcFromString), (time) =>
  CoreRuntime.run(ActivityLog.Service.use((log) => log.countSince(time))),
);
