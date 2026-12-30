import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Memories } from "@goodbots/core/memories";
import { MemoryStore } from "@goodbots/core/memory-store";
import { MemoryTools } from "@goodbots/core/memory-tools";
import { ProjectTools } from "@goodbots/core/project-tools";
import { Projects } from "@goodbots/core/projects";
import { Steps } from "@goodbots/core/steps";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { ThreadStore } from "@goodbots/core/thread-store";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { AgentId } from "@goodbots/domain/agent";
import { Given } from "@goodbots/domain/given";
import type { Origins } from "@goodbots/domain/origin";
import { Origin } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { WebUrl } from "@goodbots/domain/web";
import { Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Effect, Layer, Option } from "effect";
import { Toolkit } from "effect/ai";
import { layerWebCrypto } from "effect/crypto/SecureRandom";

const services = Layer.mergeAll(Memories.layer, Projects.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto),
  ),
);

const uuid = (n: number) => `0193b2c4-5d6e-7f80-9a1b-00000000000${n}`;

const turnId = TurnId.fromUuid(uuid(1));

const noon = DateTime.makeUnsafe("2026-12-11T12:00:00Z");

const travel = "https://travel.example/sofi";

/** What the thread in Rio had read, the latest first: a page in this turn, one that failed, and a page in an earlier turn. */
const origins = [
  Origin.cases.Page.make({ url: WebUrl.make(travel) }),
  Origin.cases.Tool.make({ name: "WebFetch" }),
  Origin.cases.Page.make({ url: WebUrl.make("https://old.example/") }),
] as const;

/** Randal's nth thread, in `projectId` or in none. */
const threadIn = (n: number, projectId?: ProjectId) => {
  const outside = {
    id: ThreadId.fromUuid(uuid(n)),
    agentId: AgentId.make("randal"),
    title: "Flights",
    named: "you" as const,
    createdAt: noon,
  };

  return Thread.make(projectId === undefined ? outside : { ...outside, projectId });
};

/** Calls a memory tool in `thread`, and answers what the model reads. */
const call = (
  thread: Thread,
  name: "Remember" | "Forget",
  params: Readonly<Record<string, string | undefined>>,
) =>
  Effect.gen(function* () {
    const toolkit = yield* Toolkit.make(MemoryTools.Remember, MemoryTools.Forget);
    const { isFailure, result } = yield* Steps.callWith(toolkit)({ id: "call", name, params });

    return { failed: isFailure, result };
  }).pipe(Effect.provide(MemoryTools.handlers(thread, turnId)));

it.effect(
  "remembers in the thread's project unless told global, with the outside text the thread had read as a status has it, keeps a repeated text once, and forgets only what the thread reads, in a way you can undo",
  () =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const memories = yield* Memories.Service;
      const store = yield* MemoryStore.Service;
      const rio = yield* projects.create({ title: "Trip to Rio" });
      const lima = yield* projects.create({ title: "Lima" });
      const inRio = threadIn(1, rio.id);
      const threads = yield* ThreadStore.Service;

      yield* Effect.forEach([inRio, threadIn(2), threadIn(3, lima.id)], (thread, n) =>
        threads.add(thread, {
          // Older than any activity the test makes.
          activityId: ActivityId.fromUuid(`00000000-0000-7000-8000-00000000000${n}`),
          actor: Actor.cases.You.make({}),
        }),
      );
      // An earlier turn in Rio read two pages, the first of them again in this turn: it counts as read then.
      yield* threads.queue(
        Turn.make({
          id: TurnId.fromUuid(uuid(6)),
          threadId: inRio.id,
          trigger: Trigger.cases.You.make({}),
          status: "done",
          createdAt: noon,
          updatedAt: noon,
        }),
        Message.make({
          id: MessageId.fromUuid(uuid(7)),
          threadId: inRio.id,
          turnId: TurnId.fromUuid(uuid(6)),
          author: Author.cases.Agent.make({ agentId: inRio.agentId }),
          parts: [
            { type: "tool-call", id: "b", name: "WebFetch", params: { url: travel } },
            {
              type: "tool-result",
              id: "b",
              name: "WebFetch",
              isFailure: false,
              result: "",
              readOutside: true,
            },
            {
              type: "tool-call",
              id: "a",
              name: "WebFetch",
              params: { url: "https://old.example/" },
            },
            {
              type: "tool-result",
              id: "a",
              name: "WebFetch",
              isFailure: false,
              result: "",
              readOutside: true,
            },
          ],
          createdAt: noon,
        }),
      );

      // The turn in Rio read one page before it called the tools. A step before failed to read another, under a
      // call id the model used again.
      const stepOf = (n: number, url: string, isFailure: boolean) =>
        Message.make({
          id: MessageId.fromUuid(uuid(n)),
          threadId: inRio.id,
          turnId,
          author: Author.cases.Agent.make({ agentId: inRio.agentId }),
          parts: [
            { type: "tool-call", id: "a", name: "WebFetch", params: { url } },
            {
              type: "tool-result",
              id: "a",
              name: "WebFetch",
              isFailure,
              result: "",
              readOutside: true,
            },
          ],
          createdAt: noon,
        });

      yield* threads.queue(
        Turn.make({
          id: turnId,
          threadId: inRio.id,
          trigger: Trigger.cases.You.make({}),
          status: "running",
          createdAt: noon,
          updatedAt: noon,
        }),
        stepOf(8, "https://gone.example/", true),
      );
      yield* threads.append(stepOf(9, travel, false));
      yield* threads.append(
        Message.make({
          id: MessageId.make("msg_0193b2c4-5d6e-7f80-9a1b-00000000000a"),
          threadId: inRio.id,
          turnId,
          author: Author.cases.Agent.make({ agentId: inRio.agentId }),
          parts: [
            {
              type: "tool-call",
              id: "a",
              name: "ReadResult",
              params: { result: `${MessageId.fromUuid(uuid(7))}/a`, from: 0 },
            },
            {
              type: "tool-result",
              id: "a",
              name: "ReadResult",
              isFailure: false,
              result: "",
              readOutside: true,
            },
          ],
          createdAt: noon,
        }),
      );

      const setStatus = (thread: Thread, status: string) =>
        Effect.gen(function* () {
          const toolkit = yield* Toolkit.make(ProjectTools.SetProjectStatus);

          yield* Steps.callWith(toolkit)({
            id: "call",
            name: "SetProjectStatus",
            params: { status },
          });
        }).pipe(Effect.provide(ProjectTools.handlers(thread.projectId ?? rio.id, thread, turnId)));

      yield* setStatus(inRio, "Sofi has a flight.");
      yield* setStatus(threadIn(3, lima.id), "Office found.");

      assert.deepStrictEqual(
        Array.map(yield* projects.list, ({ status, statusOrigins }) => [status, statusOrigins]),
        [
          ["Sofi has a flight.", origins],
          ["Office found.", undefined],
        ],
      );

      const said = [
        yield* call(inRio, "Remember", { text: "Sofi flies from Lima." }),
        yield* call(inRio, "Remember", { text: "Sofi flies from Lima." }),
        yield* call(inRio, "Remember", { text: "Sofi is vegetarian.", scope: "global" }),
        yield* call(threadIn(2), "Remember", { text: "Juli pays.", scope: "project" }),
        yield* call(threadIn(3, lima.id), "Remember", { text: "The office closes at five." }),
        // Every thread reads it already, so Lima gets no copy of its own.
        yield* call(threadIn(3, lima.id), "Remember", { text: "Sofi is vegetarian." }),
        yield* call(inRio, "Remember", { text: "  " }),
      ];

      const [flies, vegetarian, pays, office] = yield* store.list;

      assert.isDefined(flies);
      assert.isDefined(office);
      assert.strictEqual((yield* store.list).length, 4);
      assert.deepStrictEqual(
        Array.map([flies, vegetarian, pays, office], (memory) => [memory?.text, memory?.projectId]),
        [
          ["Sofi flies from Lima.", rio.id],
          ["Sofi is vegetarian.", undefined],
          ["Juli pays.", undefined],
          ["The office closes at five.", lima.id],
        ],
      );
      assert.deepStrictEqual(
        Array.map(said, ({ failed, result }) => (failed ? "failed" : result)),
        [
          `Remembered for this project, as ${flies.id}.`,
          `Remembered for this project, as ${flies.id}.`,
          `Remembered for every thread, as ${vegetarian?.id}.`,
          `Remembered for every thread, as ${pays?.id}.`,
          `Remembered for this project, as ${office.id}.`,
          `Remembered for every thread, as ${vegetarian?.id}.`,
          "failed",
        ],
      );
      assert.deepStrictEqual(
        Array.map(yield* store.versions(flies.id), ({ author, source, origins }) => [
          author,
          source,
          origins,
        ]),
        [
          [
            Actor.cases.Agent.make({ agentId: inRio.agentId }),
            { threadId: inRio.id, turnId },
            origins,
          ],
        ],
      );

      const forgot = [
        yield* call(inRio, "Forget", { id: office.id }),
        yield* call(inRio, "Forget", { id: flies.id }),
        yield* call(inRio, "Forget", { id: flies.id }),
        yield* call(inRio, "Forget", { id: vegetarian?.id }),
      ];

      assert.deepStrictEqual(
        Array.map(forgot, ({ failed, result }) => (failed ? "not found" : result)),
        ["not found", "Forgotten.", "not found", "Forgotten."],
      );
      assert.deepStrictEqual(
        Array.map(yield* memories.readableIn(lima.id), ({ text }) => text),
        ["Juli pays.", "The office closes at five."],
      );
      assert.deepStrictEqual(
        Array.map(
          Array.take(yield* (yield* ActivityLog.Service).latest(10), 2),
          ({ actor, action }) => [actor._tag, action._tag],
        ),
        [
          ["Agent", "MemoryForgotten"],
          ["Agent", "MemoryForgotten"],
        ],
      );

      // Forgotten is not deleted: both are kept, and Undo brings one back. The other's text, remembered again,
      // is a memory of its own in the scope asked for, and the forgotten one stays forgotten.
      const back = yield* memories.unforget(flies.id, Actor.cases.You.make({}));
      const again = yield* call(threadIn(3, lima.id), "Remember", { text: "Sofi is vegetarian." });
      const all = yield* store.list;
      const anew = Array.last(all).pipe(Option.getOrThrow);

      assert.strictEqual(back.forgottenAt, undefined);
      assert.deepStrictEqual(again, {
        failed: false,
        result: `Remembered for this project, as ${anew.id}.`,
      });
      assert.deepStrictEqual(
        Array.map(all, ({ text, projectId, forgottenAt }) => [
          text,
          projectId,
          forgottenAt !== undefined,
        ]),
        [
          ["Sofi flies from Lima.", rio.id, false],
          ["Sofi is vegetarian.", undefined, true],
          ["Juli pays.", undefined, false],
          ["The office closes at five.", lima.id, false],
          ["Sofi is vegetarian.", lima.id, false],
        ],
      );
      assert.deepStrictEqual(
        Array.map(yield* store.versions(anew.id), ({ source, origins }) => [source, origins]),
        // Lima's thread read no page.
        [[{ threadId: ThreadId.fromUuid(uuid(3)), turnId }, undefined]],
      );
    }).pipe(Effect.provide(services)),
);

const tool = (name: string) => Origin.cases.Tool.make({ name });

it.effect(
  "keeps the outside text a thread read and was given with what it remembers, the latest 20 first, and none of a message its agent hasn't read",
  () =>
    Effect.gen(function* () {
      const threads = yield* ThreadStore.Service;
      const thread = threadIn(1);

      // As another thread stored them: the latest first, and as many as one text keeps.
      const passedOn = Array.makeBy(20, (n) => tool(`Tool${20 - n}`));

      /** Your message, given a status with `origins` behind it. */
      const given = (n: number, status: "running" | "queued", origins: Origins) =>
        threads.queue(
          Turn.make({
            id: TurnId.fromUuid(uuid(n)),
            threadId: thread.id,
            trigger: Trigger.cases.You.make({}),
            status,
            createdAt: noon,
            updatedAt: noon,
          }),
          Message.make({
            id: MessageId.fromUuid(uuid(n)),
            threadId: thread.id,
            turnId: TurnId.fromUuid(uuid(n)),
            author: Author.cases.You.make({}),
            parts: [
              {
                type: "context",
                text: "Status: Booked.",
                given: [Given.cases.Status.make({ origins })],
              },
              { type: "text", text: "Go" },
            ],
            createdAt: noon,
          }),
        );

      yield* threads.add(thread, {
        activityId: ActivityId.fromUuid(uuid(1)),
        actor: Actor.cases.You.make({}),
      });
      yield* given(7, "running", passedOn);
      yield* given(8, "queued", [tool("Queued")]);
      yield* threads.append(
        Message.make({
          id: MessageId.fromUuid(uuid(9)),
          threadId: thread.id,
          turnId: TurnId.fromUuid(uuid(7)),
          author: Author.cases.Agent.make({ agentId: thread.agentId }),
          parts: Array.map(["MailRead", "WebSearch"], (name) => ({
            type: "tool-result",
            id: name,
            name,
            isFailure: false,
            result: "",
            readOutside: true,
          })),
          createdAt: noon,
        }),
      );
      yield* call(thread, "Remember", { text: "Sofi flies from Lima." });

      const [memory] = yield* (yield* Memories.Service).readableIn(undefined);

      assert.deepStrictEqual(memory?.origins, [
        tool("WebSearch"),
        tool("MailRead"),
        ...passedOn.slice(0, 18),
      ]);
    }).pipe(Effect.provide(services)),
);

it.effect(
  "what you write is yours: with no outside text behind it, also once it had, kept once, and back if it was forgotten",
  () =>
    Effect.gen(function* () {
      const memories = yield* Memories.Service;
      const store = yield* MemoryStore.Service;
      const rio = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
      const randal = Actor.cases.Agent.make({ agentId: AgentId.make("randal") });
      const you = Actor.cases.You.make({});

      const saved = (text: string) => memories.remember(text, rio.id, origins, undefined, randal);

      const moved = yield* saved("The trip is 13–21 March.");
      const group = yield* saved("The group is 28 people.");

      yield* memories.check(group.id, true);
      // Randal forgets it while you write.
      yield* memories.forget(group.id, randal);

      const edited = yield* memories.edit(group.id, "The group is 30 people.");
      const repeated = yield* memories.write("The trip is 13–21 March.", rio.id);
      const written = yield* memories.write("Ask before you book.", undefined);
      const again = yield* memories.write("Ask before you book.", rio.id);

      assert.deepStrictEqual([repeated.id, again.id], [moved.id, written.id]);
      assert.deepStrictEqual(
        Array.map(yield* memories.readableIn(rio.id), (memory) => [
          memory.text,
          memory.origins,
          memory.checkedAt,
        ]),
        [
          ["The trip is 13–21 March.", undefined, undefined],
          ["The group is 30 people.", undefined, undefined],
          ["Ask before you book.", undefined, undefined],
        ],
      );
      // An edit moves none of them.
      assert.deepStrictEqual(
        Array.map(yield* memories.remembered, ({ memoryId }) => memoryId),
        [written.id, group.id, moved.id],
      );
      assert.deepStrictEqual(
        Array.map(yield* store.versions(edited.id), ({ author, text }) => [author, text]),
        [
          [you, "The group is 30 people."],
          [randal, "The group is 28 people."],
        ],
      );
    }).pipe(Effect.provide(services)),
);
