import { assert, it } from "@effect/vitest";
import { ThreadStore } from "@goodbots/core/thread-store";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { AgentId } from "@goodbots/domain/agent";
import { Author, textOf } from "@goodbots/domain/message";
import { ProjectId } from "@goodbots/domain/project";
import type { ThreadId } from "@goodbots/domain/thread";
import { Array, Effect, Fiber, Layer, Ref, Schema } from "effect";
import { AiError } from "effect/ai";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { randal, randalOnly } from "./fixtures.ts";
import { ScriptedModel } from "./scripted-model.ts";

/** Everything Threads needs, with the model answering `replies` in order. */
const servicesWith = (replies: Parameters<typeof ScriptedModel.layer>[0]) =>
  Layer.mergeAll(
    SqliteDatabase.layer({ filename: ":memory:" }),
    randalOnly,
    ScriptedModel.layer(replies),
    layerWebCrypto,
  );

const threadsWith = (replies: Parameters<typeof ScriptedModel.layer>[0]) =>
  Threads.layer.pipe(Layer.provideMerge(servicesWith(replies)));

const rateLimited = Effect.fail(
  AiError.make({ module: "test", method: "generateText", reason: new AiError.RateLimitError({}) }),
);

const stranger = AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000009");

const nowhere = ProjectId.make("prj_0193b2c4-5d6e-7f80-9a1b-000000000009");

const startFlights = Effect.flatMap(Threads.Service, (threads) =>
  threads.start({ agentId: randal.id, title: "Flights" }),
);

/** Who wrote each message and what it says. */
const transcript = Array.map((message: Parameters<typeof textOf>[0]) => [
  message.author._tag,
  textOf(message),
]);

it.effect(
  "sends the agent's instructions and the whole thread, and stores both sides in their turn",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const thread = yield* startFlights;

      yield* threads.send(thread.id, "Is Sofi booked?");

      const { reply } = yield* threads.send(thread.id, "And Juli?");

      const history = yield* threads.history(thread.id);
      const turns = yield* (yield* ThreadStore.Service).turns(thread.id);
      const [, second] = yield* (yield* ScriptedModel.Service).prompts;

      assert.deepStrictEqual(reply.author, Author.cases.Agent.make({ agentId: randal.id }));
      assert.deepStrictEqual(transcript(history), [
        ["You", "Is Sofi booked?"],
        ["Agent", "Yes."],
        ["You", "And Juli?"],
        ["Agent", "Not yet."],
      ]);
      assert.deepStrictEqual(
        Array.map(history, ({ turnId }) => turnId),
        Array.flatMap(turns, ({ id }) => [id, id]),
      );
      assert.isDefined(second);
      assert.deepStrictEqual(
        Array.map(second.content, ({ role }) => role),
        ["system", "user", "assistant", "user"],
      );
    }).pipe(Effect.provide(threadsWith([Effect.succeed("Yes."), Effect.succeed("Not yet.")]))),
);

it.effect("refuses a blank reply as EmptyReply", () =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;
    const thread = yield* startFlights;

    const error = yield* Effect.flip(threads.send(thread.id, "Hi"));

    assert.strictEqual(error._tag, "Threads.EmptyReply");
  }).pipe(Effect.provide(threadsWith([Effect.succeed("  ")]))),
);

it.effect.prop(
  "runs a thread's turns one at a time, keeps every message you send, and ends each turn done or failed",
  [Schema.Array(Schema.Boolean)],
  ([answers]) =>
    Effect.gen(function* () {
      const running = yield* Ref.make(0);
      const most = yield* Ref.make(0);

      /** A reply that records how many turns ask the model at once, and yields so others could join. */
      const tracked = (answer: boolean) =>
        Effect.gen(function* () {
          const now = yield* Ref.updateAndGet(running, (n) => n + 1);

          yield* Ref.update(most, (n) => Math.max(n, now));
          yield* Effect.yieldNow;

          return yield* answer ? Effect.succeed("Noted.") : rateLimited;
        }).pipe(Effect.ensuring(Ref.update(running, (n) => n - 1)));

      yield* Effect.gen(function* () {
        const threads = yield* Threads.Service;
        const thread = yield* startFlights;

        const sent = Array.map(answers, (_, n) => `Message ${n}`);

        yield* Effect.forEach(sent, (text) => Effect.exit(threads.send(thread.id, text)), {
          concurrency: "unbounded",
        });

        const history = yield* threads.history(thread.id);

        assert.strictEqual(yield* Ref.get(most), Math.min(answers.length, 1));
        assert.sameMembers(
          Array.map(
            Array.filter(history, ({ author }) => Author.guards.You(author)),
            textOf,
          ),
          sent,
        );
        assert.strictEqual(
          Array.filter(history, ({ author }) => Author.guards.Agent(author)).length,
          Array.filter(answers, Boolean).length,
        );

        const turns = yield* (yield* ThreadStore.Service).turns(thread.id);

        assert.sameMembers(
          Array.map(turns, ({ status, failure }) => `${status} ${failure ?? ""}`),
          Array.map(answers, (answer) => (answer ? "done " : "failed RateLimitError")),
        );
      }).pipe(Effect.provide(threadsWith(Array.map(answers, tracked))));
    }),
);

it.effect("refuses to start a thread with an unknown agent or in a missing project", () =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;

    const errors = yield* Effect.all([
      Effect.flip(threads.start({ agentId: stranger, title: "Hi" })),
      Effect.flip(threads.start({ agentId: randal.id, projectId: nowhere, title: "Hi" })),
    ]);

    assert.deepStrictEqual(
      Array.map(errors, ({ _tag }) => _tag),
      ["AgentNotFound", "ProjectNotFound"],
    );
    assert.deepStrictEqual(yield* threads.list, []);
  }).pipe(Effect.provide(threadsWith([]))),
);

it.effect(
  "keeps turns going when their senders stop waiting, and interrupts them when goodbots stops",
  () =>
    Effect.gen(function* () {
      const store = yield* ThreadStore.Service;

      const statuses = (threadId: ThreadId) =>
        Effect.map(
          store.turns(threadId),
          Array.map(({ status }) => status),
        );

      const thread = yield* Effect.gen(function* () {
        const threads = yield* Threads.Service;
        const started = yield* startFlights;

        const first = yield* Effect.forkChild(threads.send(started.id, "First"));
        const second = yield* Effect.forkChild(threads.send(started.id, "Second"));

        yield* Effect.yieldNow;

        yield* Fiber.interrupt(second);
        yield* Fiber.interrupt(first);

        assert.deepStrictEqual(yield* statuses(started.id), ["running", "queued"]);

        return started;
      }).pipe(Effect.provide(Threads.layer));

      assert.deepStrictEqual(yield* statuses(thread.id), ["interrupted", "interrupted"]);
    }).pipe(Effect.provide(servicesWith([Effect.never]))),
);
