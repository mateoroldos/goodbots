import { assert, it } from "@effect/vitest";
import { ThreadStore } from "@goodbots/core/thread-store";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Agent, AgentId, AgentNotFound } from "@goodbots/domain/agent";
import { Agents } from "@goodbots/core/agents";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { Author, Message, MessageId, textOf } from "@goodbots/domain/message";
import { ProjectId } from "@goodbots/domain/project";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import {
  Array,
  DateTime,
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
import { SecureRandom, layerWebCrypto } from "effect/crypto/SecureRandom";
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

/** Posts `text` as a new message, the way the page names each message it sends. */
const post = (threadId: ThreadId, text: string) =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;
    const random = yield* SecureRandom;

    return yield* threads.post(threadId, MessageId.fromUuid(yield* random.uuidV7()), text);
  });

/** Waits until a turn ends: done, failed or interrupted. */
const ended = (threadId: ThreadId, turnId: TurnId) =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;

    const found = yield* threads.watch(threadId).pipe(
      Stream.map(({ turns }) => Array.findFirst(turns, ({ id }) => id === turnId)),
      Stream.filter(
        (turn) =>
          Option.isSome(turn) && ["done", "failed", "interrupted"].includes(turn.value.status),
      ),
      Stream.runHead,
    );

    return yield* Effect.fromOption(Option.flatten(found)).pipe(Effect.orDie);
  });

/** Posts `text` and waits until the turn it starts ends. */
const settled = (threadId: ThreadId, text: string) =>
  Effect.flatMap(post(threadId, text), ({ turnId }) => ended(threadId, turnId));

/** How a turn ended: its status, and why it failed. */
const outcome = ({ status, failure }: Turn) => `${status} ${failure ?? ""}`;

it.effect(
  "sends the agent's instructions and the whole thread, and stores both sides in their turn",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const thread = yield* startFlights;

      yield* settled(thread.id, "Is Sofi booked?");
      yield* settled(thread.id, "And Juli?");

      const history = yield* threads.history(thread.id);
      const turns = yield* (yield* ThreadStore.Service).turns(thread.id);
      const [, second] = yield* (yield* ScriptedModel.Service).prompts;

      assert.deepStrictEqual(
        Array.map(history, ({ author }) => author),
        Array.flatten(
          Array.replicate(
            [Author.cases.You.make({}), Author.cases.Agent.make({ agentId: randal.id })],
            2,
          ),
        ),
      );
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

    const turn = yield* settled(thread.id, "Hi");

    assert.strictEqual(outcome(turn), "failed Threads.EmptyReply");
    assert.deepStrictEqual(transcript(yield* threads.history(thread.id)), [["You", "Hi"]]);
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

        yield* Effect.forEach(sent, (text) => settled(thread.id, text), {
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
          Array.map(turns, outcome),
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
  "runs posted turns on their own, one at a time, and interrupts them when goodbots stops",
  () =>
    Effect.gen(function* () {
      const store = yield* ThreadStore.Service;

      const statuses = (threadId: ThreadId) =>
        Effect.map(
          store.turns(threadId),
          Array.map(({ status }) => status),
        );

      const thread = yield* Effect.gen(function* () {
        const started = yield* startFlights;

        yield* post(started.id, "First");
        yield* post(started.id, "Second");
        yield* Effect.yieldNow;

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
      yield* settled(flights.id, "Fourth").pipe(Effect.provide(Threads.layer));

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

it.effect("stops the running turn and the ones queued behind it", () =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;
    const store = yield* ThreadStore.Service;
    const thread = yield* startFlights;

    yield* post(thread.id, "First");
    yield* post(thread.id, "Second");
    yield* Effect.yieldNow;
    yield* threads.stop(thread.id);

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
      yield* post(thread.id, "Is Sofi booked?");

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
    yield* post(thread.id, "Is Sofi booked?");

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

    const turn = yield* settled(thread.id, "Is Sofi booked?");

    yield* Fiber.join(seen);

    assert.strictEqual(outcome(turn), "failed Threads.EmptyReply");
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

      const turns = yield* Effect.forEach([randal, tomi, lost], (agent) =>
        Effect.gen(function* () {
          const thread = yield* threads.start({ agentId: agent.id, title: agent.name });

          return yield* settled(thread.id, "Are we booked?");
        }),
      );

      assert.deepStrictEqual(yield* (yield* ScriptedModel.Service).models, [
        "default",
        "openrouter/moonshotai/kimi-k2",
        "nowhere/model",
      ]);
      assert.deepStrictEqual(Array.map(turns, outcome), ["done ", "done ", "failed ModelNotFound"]);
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

      const first = yield* settled(thread.id, "Is Sofi booked?");
      const second = yield* settled(thread.id, "And Juli?");

      assert.deepStrictEqual(yield* (yield* ScriptedModel.Service).models, [
        "openrouter/moonshotai/kimi-k2",
        "anthropic/claude-opus-5-5",
        "openrouter/moonshotai/kimi-k2",
        "anthropic/claude-opus-5-5",
      ]);
      assert.deepStrictEqual(Array.map([first, second], outcome), [
        "done ",
        "failed RateLimitError",
      ]);
      assert.deepStrictEqual(transcript(yield* threads.history(thread.id)), [
        ["You", "Is Sofi booked?"],
        ["Agent", "Yes."],
        ["You", "And Juli?"],
      ]);
    }).pipe(
      Effect.provide(
        threadsAmong([juli], [rateLimited, Effect.succeed("Yes."), rateLimited, rateLimited]),
      ),
    ),
);

it.effect(
  "stores and runs a message posted twice once, refuses its id for another message, and orders it by when it was stored, whatever its id says",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const thread = yield* startFlights;

      // Named by a page whose clock runs far ahead, so its id sorts after the reply's.
      const resent = MessageId.fromUuid("ffffffff-ffff-7fff-bfff-ffffffffffff");

      const elsewhere = yield* startFlights;

      const first = yield* threads.post(thread.id, resent, "Is Sofi booked?");
      const again = yield* threads.post(thread.id, resent, "Is Sofi booked?");
      const otherText = yield* Effect.flip(threads.post(thread.id, resent, "And Juli?"));
      const otherThread = yield* Effect.flip(threads.post(elsewhere.id, resent, "Is Sofi booked?"));

      yield* ended(thread.id, first.turnId);

      assert.deepStrictEqual(again, first);
      assert.deepStrictEqual(
        Array.map([otherText, otherThread], ({ _tag }) => _tag),
        ["MessageIdTaken", "MessageIdTaken"],
      );
      assert.deepStrictEqual(transcript(yield* threads.history(thread.id)), [
        ["You", "Is Sofi booked?"],
        ["Agent", "Yes."],
      ]);
      assert.strictEqual((yield* (yield* ScriptedModel.Service).prompts).length, 1);
    }).pipe(
      Effect.provide(
        threadsWith([
          Effect.andThen(TestClock.adjust("1 second"), Effect.succeed("Yes.")),
          Effect.succeed("Again."),
        ]),
      ),
    ),
);
