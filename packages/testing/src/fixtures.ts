import { Connections } from "@goodbots/core/connections";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { History } from "@goodbots/core/history";
import { Links } from "@goodbots/core/links";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Schedules } from "@goodbots/core/schedules";
import { Tasks } from "@goodbots/core/tasks";
import { Settings } from "@goodbots/core/settings";
import type { Settings as SettingsValue } from "@goodbots/domain/settings";
import { Versions } from "@goodbots/core/versions";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Web } from "@goodbots/core/web";
import { noon, randal, uuid } from "@goodbots/database-sqlite/test-fixtures";
import { ThreadStore } from "@goodbots/core/thread-store";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { Agent, AgentId } from "@goodbots/domain/agent";
import { AgentIdTaken, AgentNotFound } from "@goodbots/domain/agent";
import { AddressNotPublic } from "@goodbots/domain/connection";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import type { ProjectId } from "@goodbots/domain/project";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import { Array, Effect, Layer, Stream } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";

export { noon, randal, uuid };

/** The install's settings: `default` as the model, no rules, but for `changed`. */
export const install = (changed: Partial<SettingsValue>) =>
  Layer.succeed(Settings.Service)(
    Settings.Service.of({
      current: Effect.succeed({
        model: ["default"],
        isModelOpen: true,
        rules: {},
        connections: [],
        warnings: [],
        ...changed,
      }),
      addConnection: () => Effect.void,
      changeConnection: () => Effect.void,
      chooseModel: () => Effect.void,
      setTimezone: () => Effect.void,
    }),
  );

/** A workspace with `agents`, each one told to plan trips, History off, and `default` as the settings' model. */
export const agentsOnly = (...agents: ReadonlyArray<Agent>) =>
  Layer.mergeAll(
    Layer.succeed(Versions.Service)(Versions.Service.of(Versions.none)),
    install({}),
    Layer.succeed(Agents.Service)(
      Agents.Service.of({
        list: Effect.succeed(agents),
        broken: Effect.succeed([]),
        followBroken: Stream.succeed([]),
        get: (agentId) =>
          Effect.fromOption(Array.findFirst(agents, ({ id }) => id === agentId)).pipe(
            Effect.map((agent) => ({ agent, instructions: "You plan trips." })),
            Effect.mapError(() => new AgentNotFound({ agentId })),
          ),
        create: (agentId) =>
          Array.some(agents, ({ id }) => id === agentId)
            ? Effect.fail(new AgentIdTaken({ agentId }))
            : Effect.void,
        open: (agentId) =>
          Effect.fromOption(Array.findFirst(agents, ({ id }) => id === agentId)).pipe(
            Effect.map((agent) => ({ agent, instructions: "You plan trips.", digest: "now" })),
            Effect.mapError(() => new AgentNotFound({ agentId })),
          ),
        edit: () => Effect.void,
        setRule: () => Effect.void,
      }),
    ),
  );

/** A workspace with one agent, Randal. */
export const randalOnly = agentsOnly(randal);

/** A web no test reads a page of. */
export const noPages = Layer.succeed(
  Web.Service,
  Web.Service.of({ fetch: () => Effect.die("This test reads no page") }),
);

/** Approvals on their own database. */
export const approvals = Approvals.layer.pipe(
  Layer.provideMerge(SqliteDatabase.layer({ filename: ":memory:" })),
  Layer.provide(layerWebCrypto),
);

/** What waits on you, read as the web app does: now, and again after each change with activity. */
export const waitingLists = Stream.unwrap(
  Effect.gen(function* () {
    const log = yield* ActivityLog.Service;
    const { pending } = yield* Approvals.Service;

    return Stream.mapEffect(log.follow, () => pending);
  }),
);

/** Connections of an install that has none. */
export const noConnections: Connections.Interface = {
  states: () => Effect.succeed([]),
  checkPublic: () => Effect.fail(new AddressNotPublic()),
  isSignedIn: () => Effect.succeed(false),
  signIn: () => Effect.die("No one signs in here."),
  finishSignIn: () => Effect.die("No one signs in here."),
  signOut: () => Effect.void,
  tryNow: () => Effect.void,
  follow: Stream.never,
};

/** What goodbots' own tools run on, besides what a test gives: the workspace, the database, the web and the files. */
export const toolServices = Layer.mergeAll(
  Projects.layer,
  Links.layer,
  Tasks.layer,
  Memories.layer,
  Schedules.layer,
  History.layer.pipe(Layer.provide(Layer.succeed(Connections.Service, noConnections))),
);

/** The tools for a project's Board, in the order a thread in one is offered them. */
export const boardTools = [
  "ReadBoard",
  "AddTasks",
  "ChangeTask",
  "RemoveTask",
  "AddLink",
  "RemoveLink",
] as const;

/** Rules that leave an agent no tool for the Board. */
export const noBoard = {
  ReadBoard: "never",
  AddTasks: "never",
  ChangeTask: "never",
  RemoveTask: "never",
  AddLink: "never",
  RemoveLink: "never",
} as const;

/** The schedule tools, in the order a turn you started is offered them. */
export const scheduleTools = [
  "AddSchedule",
  "ChangeSchedule",
  "EndSchedule",
  "ListSchedules",
] as const;

/** Rules that leave an agent no schedule tool. */
export const noScheduling = {
  AddSchedule: "never",
  ChangeSchedule: "never",
  EndSchedule: "never",
  ListSchedules: "never",
} as const;

/** Stores the `n`th thread, of `agentId`, whose one turn has the messages you wrote and what a page said. */
export const threadOf = Effect.fnUntraced(function* (
  n: number,
  {
    agentId = randal.id,
    projectId,
    wrote = "Hi",
    page,
    tool = "read-mail",
  }: {
    readonly agentId?: AgentId;
    readonly projectId?: ProjectId;
    readonly wrote?: string;
    readonly page?: string;
    readonly tool?: string;
  } = {},
) {
  const store = yield* ThreadStore.Service;
  const turnId = TurnId.fromUuid(uuid(n));

  const thread = Thread.make({
    id: ThreadId.fromUuid(uuid(n)),
    agentId,
    title: "Trip",
    named: "you",
    createdAt: noon,
    ...(projectId !== undefined && { projectId }),
  });

  const message = { threadId: thread.id, turnId, createdAt: noon };

  yield* store.add(thread, {
    activityId: ActivityId.fromUuid(uuid(n)),
    actor: Actor.cases.You.make({}),
  });
  yield* store.queue(
    Turn.make({
      id: turnId,
      threadId: thread.id,
      trigger: Trigger.cases.You.make({}),
      status: "queued",
      createdAt: noon,
      updatedAt: noon,
    }),
    Message.make({
      ...message,
      id: MessageId.fromUuid(uuid(n)),
      author: Author.cases.You.make({}),
      parts: [{ type: "text", text: wrote }],
    }),
  );

  yield* store.advance(turnId, Event.cases.Start.make({}));

  if (page !== undefined) {
    yield* store.append(
      Message.make({
        ...message,
        id: MessageId.fromUuid(uuid(n + 4)),
        author: Author.cases.Agent.make({ agentId }),
        parts: [
          { type: "tool-call", id: "a", name: tool, params: {} },
          {
            type: "tool-result",
            id: "a",
            name: tool,
            isFailure: false,
            result: page,
            readOutside: true,
          },
        ],
      }),
    );
  }

  return thread;
});
