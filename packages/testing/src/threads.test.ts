import { assert, it } from "@effect/vitest";
import { ThreadStore } from "@goodbots/core/thread-store";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Agent, AgentId, AgentNotFound, ModelNotFound } from "@goodbots/domain/agent";
import { Agents } from "@goodbots/core/agents";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { Author, Message, MessageId, textOf } from "@goodbots/domain/message";
import { ProjectId } from "@goodbots/domain/project";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import {
  Array,
  Cause,
  DateTime,
  Exit,
  Effect,
  Fiber,
  Latch,
  Layer,
  Number,
  Option,
  Ref,
  Schema,
  Stream,
} from "effect";
import { AiError } from "effect/ai";
import { TestClock } from "effect/testing";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { noon, randal, randalOnly, uuid } from "./fixtures.ts";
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

it.effect(
  "on start, ends a turn left running as interrupted without asking again, and runs queued ones in order",
  () =>
    Effect.gen(function* () {
      const store = yield* ThreadStore.Service;

      const flights = Thread.make({
        id: ThreadId.fromUuid(uuid(1)),
        agentId: randal.id,
        title: "Flights",
        createdAt: noon,
      });

      /** Stores the nth message you sent and the queued turn it started, as a previous run left them. */
      const left = (n: number, text: string) => {
        const turn = Turn.make({
          id: TurnId.fromUuid(uuid(n)),
          threadId: flights.id,
          trigger: Trigger.cases.You.make({}),
          status: "queued",
          createdAt: noon,
          updatedAt: noon,
        });

        const yours = Message.make({
          id: MessageId.fromUuid(uuid(n)),
          threadId: flights.id,
          turnId: turn.id,
          author: Author.cases.You.make({}),
          parts: [{ type: "text", text }],
          createdAt: noon,
        });

        return Effect.as(store.queue(turn, yours), turn.id);
      };

      yield* store.add(flights, {
        activityId: ActivityId.fromUuid(uuid(1)),
        actor: Actor.cases.You.make({}),
      });

      const crashed = yield* left(1, "First");

      yield* store.advance(crashed, Event.cases.Start.make({}));
      yield* left(2, "Second");
      yield* left(3, "Third");

      // goodbots starts again at noon, after the last run left these turns.
      yield* TestClock.setTime(DateTime.toEpochMillis(noon));

      // Your next message queues behind the resumed turns, so its reply means they are done.
      yield* Effect.gen(function* () {
        const threads = yield* Threads.Service;

        yield* threads.send(flights.id, "Fourth");
      }).pipe(Effect.provide(Threads.layer));

      const turns = yield* store.turns(flights.id);

      const replies = Array.filter(yield* store.history(flights.id), ({ author }) =>
        Author.guards.Agent(author),
      );

      assert.deepStrictEqual(
        Array.map(turns, ({ status }) => status),
        ["interrupted", "done", "done", "done"],
      );
      assert.deepStrictEqual(
        Array.map(replies, (reply) => [reply.turnId, textOf(reply)]),
        Array.zip(
          Array.map(Array.drop(turns, 1), ({ id }) => id),
          ["Two", "Three", "Four"],
        ),
      );
      assert.strictEqual((yield* (yield* ScriptedModel.Service).prompts).length, 3);
    }).pipe(
      Effect.provide(
        servicesWith([Effect.succeed("Two"), Effect.succeed("Three"), Effect.succeed("Four")]),
      ),
    ),
);

it.effect(
  "stops the running turn and the ones queued behind it, and their sends end TurnStopped",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const store = yield* ThreadStore.Service;
      const thread = yield* startFlights;

      const first = yield* Effect.forkChild(Effect.flip(threads.send(thread.id, "First")));
      const second = yield* Effect.forkChild(Effect.flip(threads.send(thread.id, "Second")));

      yield* Effect.yieldNow;
      yield* threads.stop(thread.id);

      const errors = yield* Fiber.joinAll([first, second]);

      assert.deepStrictEqual(
        Array.map(errors, ({ _tag }) => _tag),
        ["Threads.TurnStopped", "Threads.TurnStopped"],
      );
      assert.deepStrictEqual(
        Array.map(yield* store.turns(thread.id), ({ status }) => status),
        ["interrupted", "interrupted"],
      );
      assert.strictEqual((yield* (yield* ScriptedModel.Service).prompts).length, 1);
    }).pipe(Effect.provide(threadsWith([Effect.never]))),
);

/** Holds the model's answer until the watcher has seen the turn running. */
const answerGate = Latch.makeUnsafe();

it.effect(
  "watches a posted message's turn: the thread as stored first, then each change, only moving forward",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const thread = yield* startFlights;
      const watching = yield* Latch.make();

      const seen = yield* Effect.forkChild(
        threads.watch(thread.id).pipe(
          Stream.tap(({ turns }) =>
            Effect.andThen(
              watching.open,
              Array.some(turns, ({ status }) => status === "running")
                ? answerGate.open
                : Effect.void,
            ),
          ),
          Stream.takeUntil(({ turns }) => Array.some(turns, ({ status }) => status === "done")),
          Stream.runCollect,
        ),
      );

      yield* watching.await;
      // `post` returns before the turn runs; only the watcher sees it finish.
      yield* threads.post(thread.id, "Is Sofi booked?");

      const conversations = yield* Fiber.join(seen);

      // Where the turn was in each conversation seen: 0 queued, 1 running, 2 done.
      const steps = Array.flatMap(conversations, ({ turns }) =>
        Array.map(turns, ({ status }) => ["queued", "running", "done"].indexOf(status)),
      );

      assert.deepStrictEqual(
        Option.map(Array.head(conversations), ({ messages }) => messages),
        Option.some([]),
      );
      assert.deepStrictEqual(
        Option.map(Array.last(conversations), ({ messages }) => transcript(messages)),
        Option.some([
          ["You", "Is Sofi booked?"],
          ["Agent", "Yes."],
        ]),
      );
      assert.deepStrictEqual(steps, Array.sort(steps, Number.Order));
    }).pipe(
      Effect.provide(threadsWith([Effect.andThen(answerGate.await, Effect.succeed("Yes."))])),
    ),
);

it.effect("drafts the reply as it streams, then drops the draft once the reply is stored", () =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;
    const thread = yield* startFlights;
    const watching = yield* Latch.make();

    // Every draft until the first one written is gone again.
    const seen = yield* Effect.forkChild(
      threads.draft(thread.id).pipe(
        Stream.tap(() => watching.open),
        Stream.mapAccum(
          () => false,
          (wrote, draft) => [
            wrote || Option.isSome(draft),
            [{ draft, done: wrote && Option.isNone(draft) }],
          ],
        ),
        Stream.takeUntil(({ done }) => done),
        Stream.map(({ draft }) => Option.map(draft, ({ text }) => text)),
        Stream.runCollect,
      ),
    );

    yield* watching.await;
    yield* threads.post(thread.id, "Is Sofi booked?");

    const drafts = yield* Fiber.join(seen);
    const [, reply] = yield* threads.history(thread.id);

    assert.deepStrictEqual(drafts, [
      Option.none(),
      Option.some("Yes, "),
      Option.some("Yes, she's "),
      Option.some("Yes, she's booked."),
      Option.none(),
    ]);
    assert.strictEqual(reply === undefined ? undefined : textOf(reply), "Yes, she's booked.");
  }).pipe(Effect.provide(threadsWith([Effect.succeed("Yes, she's booked.")]))),
);

it.effect("drops the draft when the turn ends without a reply", () =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;
    const thread = yield* startFlights;
    const watching = yield* Latch.make();

    // Every draft until the first one written is gone again.
    const seen = yield* Effect.forkChild(
      threads.draft(thread.id).pipe(
        Stream.tap(() => watching.open),
        Stream.mapAccum(
          () => false,
          (wrote, draft) => [wrote || Option.isSome(draft), [wrote && Option.isNone(draft)]],
        ),
        Stream.takeUntil((done) => done),
        Stream.runDrain,
      ),
    );

    yield* watching.await;

    const failure = yield* Effect.flip(threads.send(thread.id, "Is Sofi booked?"));

    yield* Fiber.join(seen);

    assert.strictEqual(failure._tag, "Threads.EmptyReply");
  }).pipe(Effect.provide(threadsWith([Effect.succeed("  ")]))),
);

const tomi = Agent.make({
  id: AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000002"),
  name: "Tomi",
  model: "openrouter/moonshotai/kimi-k2",
});

const lost = Agent.make({
  id: AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000003"),
  name: "Lost",
  model: "nowhere/model",
});

/** Threads in a workspace with `agents`, the model answering `replies` in order. */
const threadsAmong = (
  agents: ReadonlyArray<Agent>,
  replies: Parameters<typeof ScriptedModel.layer>[0],
) =>
  Threads.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        Layer.succeed(Agents.Service)(
          Agents.Service.of({
            list: Effect.succeed(agents),
            get: (agentId) =>
              Effect.fromOption(Array.findFirst(agents, ({ id }) => id === agentId)).pipe(
                Effect.map((agent) => ({ agent, instructions: "You plan trips." })),
                Effect.mapError(() => new AgentNotFound({ agentId })),
              ),
          }),
        ),
        ScriptedModel.layer(replies),
        layerWebCrypto,
      ),
    ),
  );

it.effect(
  "thinks with the model its agent names, else the default, and fails the turn for a model goodbots doesn't know",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const store = yield* ThreadStore.Service;

      const sends = yield* Effect.forEach([randal, tomi, lost], (agent) =>
        Effect.gen(function* () {
          const thread = yield* threads.start({ agentId: agent.id, title: agent.name });

          return { thread, exit: yield* Effect.exit(threads.send(thread.id, "Are we booked?")) };
        }),
      );

      const exits = Array.map(sends, ({ exit }) => exit);

      const lostTurns = yield* Effect.forEach(Array.drop(sends, 2), ({ thread }) =>
        store.turns(thread.id),
      ).pipe(Effect.map(Array.flatten));

      assert.deepStrictEqual(yield* (yield* ScriptedModel.Service).models, [
        "default",
        "openrouter/moonshotai/kimi-k2",
        "nowhere/model",
      ]);
      assert.deepStrictEqual(
        Array.map(exits, (exit) => (Exit.isSuccess(exit) ? "answered" : Cause.squash(exit.cause))),
        ["answered", "answered", new ModelNotFound({ model: "nowhere/model" })],
      );
      assert.deepStrictEqual(
        Array.map(lostTurns, ({ status, failure }) => `${status} ${failure ?? ""}`),
        ["failed ModelNotFound"],
      );
    }).pipe(
      Effect.provide(
        threadsAmong([randal, tomi, lost], [Effect.succeed("Yes."), Effect.succeed("Yes.")]),
      ),
    ),
);

const juli = Agent.make({
  id: AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000004"),
  name: "Juli",
  model: ["openrouter/moonshotai/kimi-k2", "anthropic/claude-opus-5-5"],
});

it.effect(
  "asks an agent's next model when one fails, and fails the turn only when the last one does",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const thread = yield* threads.start({ agentId: juli.id, title: "Flights" });

      const first = yield* Effect.exit(threads.send(thread.id, "Is Sofi booked?"));
      const second = yield* Effect.exit(threads.send(thread.id, "And Juli?"));

      assert.deepStrictEqual(yield* (yield* ScriptedModel.Service).models, [
        "openrouter/moonshotai/kimi-k2",
        "anthropic/claude-opus-5-5",
        "openrouter/moonshotai/kimi-k2",
        "anthropic/claude-opus-5-5",
      ]);
      assert.deepStrictEqual(
        Exit.map(first, ({ reply }) => textOf(reply)),
        Exit.succeed("Yes."),
      );
      assert.deepStrictEqual(
        Exit.isFailure(second) ? Cause.squash(second.cause) : undefined,
        new Threads.TurnFailed({ threadId: thread.id, reason: new AiError.RateLimitError({}) }),
      );
    }).pipe(
      Effect.provide(
        threadsAmong([juli], [rateLimited, Effect.succeed("Yes."), rateLimited, rateLimited]),
      ),
    ),
);
