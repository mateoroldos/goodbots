import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Memories } from "@goodbots/core/memories";
import { MemoryStore } from "@goodbots/core/memory-store";
import { MemoryTools } from "@goodbots/core/memory-tools";
import { Projects } from "@goodbots/core/projects";
import { Steps } from "@goodbots/core/steps";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Actor } from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import type { ProjectId } from "@goodbots/domain/project";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { WebUrl } from "@goodbots/domain/web";
import { TurnId } from "@goodbots/domain/turn";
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

/** The page the turn had read before it called the tools. */
const fromWeb = [WebUrl.make("https://travel.example/sofi")];

/** Randal's nth thread, in `projectId` or in none. */
const threadIn = (n: number, projectId?: ProjectId) => {
  const outside = {
    id: ThreadId.fromUuid(uuid(n)),
    agentId: AgentId.make("randal"),
    title: "Flights",
    named: "you" as const,
    createdAt: DateTime.makeUnsafe("2026-12-11T12:00:00Z"),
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
  }).pipe(Effect.provide(MemoryTools.handlers(thread, { threadId: thread.id, turnId, fromWeb })));

it.effect(
  "remembers in the thread's project unless told global, keeps a repeated text once, and forgets only what the thread reads, in a way you can undo",
  () =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const memories = yield* Memories.Service;
      const store = yield* MemoryStore.Service;
      const rio = yield* projects.create({ title: "Trip to Rio" });
      const lima = yield* projects.create({ title: "Lima" });
      const inRio = threadIn(1, rio.id);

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
        Array.map(yield* store.versions(flies.id), ({ author, source }) => [author, source]),
        [
          [
            Actor.cases.Agent.make({ agentId: inRio.agentId }),
            { threadId: inRio.id, turnId, fromWeb },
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
        Array.map(yield* store.versions(anew.id), ({ source }) => source?.fromWeb),
        [fromWeb],
      );
    }).pipe(Effect.provide(services)),
);
