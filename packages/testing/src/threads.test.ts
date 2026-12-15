import { assert, it } from "@effect/vitest";
import { ThreadStore } from "@goodbots/core/thread-store";
import { Threads } from "@goodbots/core/threads";
import { Steps } from "@goodbots/core/steps";
import { Approvals } from "@goodbots/core/approvals";
import { ToolRules } from "@goodbots/core/tool-rules";
import { ActivityLog } from "@goodbots/core/activity-log";
import { ProjectStore } from "@goodbots/core/project-store";
import { Projects } from "@goodbots/core/projects";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Agent, AgentId } from "@goodbots/domain/agent";
import { Requester } from "@goodbots/domain/approval";
import { Action, ActivityId, Actor } from "@goodbots/domain/activity";
import { Author, Message, MessageId, textOf } from "@goodbots/domain/message";
import { Project, ProjectId } from "@goodbots/domain/project";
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
  Result,
  Schema,
  Stream,
} from "effect";
import { AiError, Tool, Toolkit } from "effect/ai";
import type { Prompt } from "effect/ai";
import { TestClock } from "effect/testing";
import { SecureRandom, layerWebCrypto } from "effect/crypto/SecureRandom";
import { agentsOnly, noon, randal, randalOnly, uuid } from "./fixtures.ts";
import { ScriptedModel } from "./scripted-model.ts";

/** Steps, built on the projects the rest of the test uses. */
type StepsLayer = Layer.Layer<Steps.Service, never, Projects.Service>;

/** Everything Threads needs, with the model answering `replies` in order. */
const servicesWith = (
  replies: Parameters<typeof ScriptedModel.layer>[0],
  steps: StepsLayer = Steps.layer,
) =>
  Layer.mergeAll(steps.pipe(Layer.provide(Projects.layer)), Approvals.layer).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        randalOnly,
        ScriptedModel.layer(replies),
        layerWebCrypto,
      ),
    ),
  );

const threadsWith = (replies: Parameters<typeof ScriptedModel.layer>[0], steps?: StepsLayer) =>
  Threads.layer.pipe(Layer.provideMerge(servicesWith(replies, steps)));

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

    assert.strictEqual(outcome(turn), "failed emptyReply");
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
          Array.map(answers, (answer) => (answer ? "done " : "failed limited")),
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

    assert.strictEqual(outcome(turn), "failed emptyReply");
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
  steps: StepsLayer = Steps.layer,
) =>
  Threads.layer.pipe(
    Layer.provideMerge(Layer.mergeAll(steps.pipe(Layer.provide(Projects.layer)), Approvals.layer)),
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        agentsOnly(...agents),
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
      assert.deepStrictEqual(Array.map(turns, outcome), ["done ", "done ", "failed modelUnknown"]);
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
      assert.deepStrictEqual(Array.map([first, second], outcome), ["done ", "failed limited"]);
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

const Book = Tool.make("Book", {
  description: "Books a seat for one traveller.",
  parameters: Schema.Struct({ name: Schema.String }),
  success: Schema.String,
  failureMode: "return",
});

const Booking = Toolkit.make(Book);

/** One tool, `Book`, that answers who it booked. */
const booking = Layer.effect(
  Steps.Service,
  Effect.map(Booking, (ready) =>
    Steps.Service.of({
      stream: (_, _rules, prompt, last) => Steps.streamWith(ready)(prompt, last),
    }),
  ),
).pipe(
  Layer.provide(Booking.toLayer({ Book: ({ name }) => Effect.succeed(`${name} is booked.`) })),
);

it.effect(
  "stores each step as a message, its tool calls with their results and its usage, and sends them back",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const thread = yield* startFlights;

      const turn = yield* settled(thread.id, "Book Sofi");

      const history = yield* threads.history(thread.id);
      const [, second] = yield* (yield* ScriptedModel.Service).prompts;

      assert.strictEqual(outcome(turn), "done ");
      assert.deepStrictEqual(
        Array.map(history, ({ parts }) => parts),
        [
          [{ type: "text", text: "Book Sofi" }],
          [
            { type: "tool-call", id: "call-1", name: "Book", params: { name: "Sofi" } },
            {
              type: "tool-result",
              id: "call-1",
              name: "Book",
              isFailure: false,
              result: "Sofi is booked.",
            },
          ],
          [{ type: "text", text: "Done, Sofi is booked." }],
        ],
      );
      assert.deepStrictEqual(
        Array.map(history, ({ usage }) => usage),
        [undefined, { inputTokens: 2, outputTokens: 0 }, { inputTokens: 4, outputTokens: 4 }],
      );
      assert.isDefined(second);
      assert.deepStrictEqual(
        Array.map(second.content, ({ role }) => role),
        ["system", "user", "assistant", "tool"],
      );
    }).pipe(
      Effect.provide(
        threadsWith(
          [
            Effect.succeed({ tool: "Book", params: { name: "Sofi" } }),
            Effect.succeed("Done, Sofi is booked."),
          ],
          booking,
        ),
      ),
    ),
);

it.effect("drafts a turn's steps as one reply, each step's text a new paragraph", () =>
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
        Stream.map(({ draft }) => draft),
        Stream.runCollect,
      ),
    );

    yield* watching.await;
    yield* settled(thread.id, "Book Sofi");

    assert.deepStrictEqual(
      Option.map(Array.last(Array.getSomes(yield* Fiber.join(seen))), ({ text }) => text),
      Option.some("Booking Sofi.\n\nDone, Sofi is booked."),
    );
  }).pipe(
    Effect.provide(
      threadsWith(
        [
          Effect.succeed({ text: "Booking Sofi.", tool: "Book", params: { name: "Sofi" } }),
          Effect.succeed("Done, Sofi is booked."),
        ],
        booking,
      ),
    ),
  ),
);

const sofi = Agent.make({
  id: AgentId.fromUuid(uuid(7)),
  name: "Sofi",
  steps: 2,
});

it.effect("asks the agent's last step to answer without tools, and ends the turn there", () =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;
    const thread = yield* threads.start({ agentId: sofi.id, title: "Flights" });

    const turn = yield* settled(thread.id, "Book Sofi");

    const [first, last, ...more] = yield* (yield* ScriptedModel.Service).prompts;

    assert.strictEqual(outcome(turn), "done ");
    assert.isDefined(first);
    assert.isDefined(last);
    assert.isEmpty(more);
    assert.deepStrictEqual(
      Array.map(last.content, ({ role }) => role),
      ["system", "user", "assistant", "tool", "user"],
    );

    const wrapUp = Array.last(last.content).pipe(
      Option.filter((message): message is Prompt.UserMessage => message.role === "user"),
      Option.flatMap(({ content }) => Array.head(content)),
      Option.filter((part): part is Prompt.TextPart => part.type === "text"),
    );

    assert.match(
      Option.getOrThrow(wrapUp).text,
      /last step this turn allows\. Answer now without calling tools/,
    );
  }).pipe(
    Effect.provide(
      threadsAmong(
        [sofi],
        [
          Effect.succeed({ tool: "Book", params: { name: "Sofi" } }),
          Effect.succeed("Sofi is booked."),
        ],
        booking,
      ),
    ),
  ),
);

const rio = Project.make({
  id: ProjectId.fromUuid(uuid(1)),
  title: "Trip to Rio",
  status: "Flights booked for two of three.",
  createdAt: noon,
});

it.effect(
  "lets an agent set its thread's project status, recorded as its activity, and returns a bad status to it",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const projects = yield* ProjectStore.Service;
      const log = yield* ActivityLog.Service;

      yield* projects.add(rio, {
        activityId: ActivityId.fromUuid(uuid(1)),
        actor: Actor.cases.You.make({}),
      });

      const thread = yield* threads.start({
        agentId: randal.id,
        projectId: rio.id,
        title: "Flights",
      });

      const elsewhere = yield* startFlights;

      const turn = yield* settled(thread.id, "All three are booked now.");
      const other = yield* settled(elsewhere.id, "Hi");

      const history = yield* threads.history(thread.id);

      const statusSet = Array.filter(yield* log.list, ({ action }) =>
        Action.guards.ProjectStatusSet(action),
      );

      assert.deepStrictEqual(Array.map([turn, other], outcome), ["done ", "done "]);
      assert.deepStrictEqual(yield* projects.list, [{ ...rio, status: "All three booked." }]);
      assert.deepStrictEqual(
        Array.map(statusSet, ({ actor, projectId }) => [actor, projectId]),
        [[Actor.cases.Agent.make({ agentId: randal.id }), rio.id]],
      );
      assert.deepStrictEqual(
        Array.flatMap(history, ({ parts }) =>
          Array.filterMap(parts, (part) =>
            part.type === "tool-result" ? Result.succeed(part.isFailure) : Result.failVoid,
          ),
        ),
        [true, false],
      );
      assert.deepStrictEqual(yield* (yield* ScriptedModel.Service).offered, [
        ["SetProjectStatus"],
        ["SetProjectStatus"],
        ["SetProjectStatus"],
        [],
      ]);
    }).pipe(
      Effect.provide(
        threadsWith([
          Effect.succeed({ tool: "SetProjectStatus", params: { status: "  " } }),
          Effect.succeed({ tool: "SetProjectStatus", params: { status: "All three booked." } }),
          Effect.succeed("Done."),
          Effect.succeed("Hi."),
        ]),
      ),
    ),
);

/** A model call that fails the way `reason` says. */
const failingWith = (reason: AiError.AiErrorReason) =>
  Effect.fail(AiError.make({ module: "test", method: "streamText", reason }));

it.effect("says why the model's provider failed a turn, in goodbots' words", () =>
  Effect.gen(function* () {
    const thread = yield* startFlights;

    const turns = yield* Effect.forEach(["One", "Two", "Three", "Four"], (text) =>
      settled(thread.id, text),
    );

    assert.deepStrictEqual(Array.map(turns, outcome), [
      "failed signedOut",
      "failed limited",
      "failed unreachable",
      "failed unreachable",
    ]);
  }).pipe(
    Effect.provide(
      threadsWith([
        failingWith(new AiError.AuthenticationError({ kind: "InvalidKey" })),
        failingWith(new AiError.QuotaExhaustedError({})),
        failingWith(
          new AiError.NetworkError({
            reason: "TransportError",
            method: "POST",
            url: "https://example.com",
          }),
        ),
        failingWith(new AiError.InternalProviderError({ description: "Overloaded" })),
      ]),
    ),
  ),
);

it.effect("keeps what the model's provider said when it fails the turn", () =>
  Effect.gen(function* () {
    const thread = yield* startFlights;

    const turn = yield* settled(thread.id, "Hi");

    assert.deepStrictEqual(
      [turn.failure, turn.failureDetail],
      [
        "refused",
        "Invalid request. The 'gpt-5.5' model is not supported when using Codex with a ChatGPT account.",
      ],
    );
  }).pipe(
    Effect.provide(
      threadsWith([
        Effect.fail(
          AiError.make({
            module: "test",
            method: "streamText",
            reason: new AiError.InvalidRequestError({
              description:
                "The 'gpt-5.5' model is not supported when using Codex with a ChatGPT account.",
            }),
          }),
        ),
      ]),
    ),
  ),
);

/** Calls that turn's agent messages hold, each with whether its result is a failure and what it says. */
const toolResults = (messages: ReadonlyArray<Message>) =>
  Array.flatMap(messages, ({ parts }) =>
    Array.filterMap(parts, (part) =>
      part.type === "tool-result" ? Result.succeed([part.isFailure, part.result]) : Result.failVoid,
    ),
  );

const rafa = Agent.make({
  id: AgentId.fromUuid(uuid(8)),
  name: "Rafa",
  steps: 2,
  model: ["openrouter/moonshotai/kimi-k2", "anthropic/claude-opus-5-5"],
});

it.effect(
  "counts a turn's steps across its models, and answers a tool called on the last step without running it",
  () =>
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const thread = yield* threads.start({ agentId: rafa.id, title: "Flights" });

      const turn = yield* settled(thread.id, "Book Sofi and Juli");

      assert.strictEqual(outcome(turn), "done ");
      assert.deepStrictEqual(toolResults(yield* threads.history(thread.id)), [
        [false, "Sofi is booked."],
        [true, "Tools are disabled on the last step."],
      ]);
    }).pipe(
      Effect.provide(
        threadsAmong(
          [rafa],
          [
            Effect.succeed({ tool: "Book", params: { name: "Sofi" } }),
            rateLimited,
            Effect.succeed({ tool: "Book", params: { name: "Juli" } }),
          ],
          booking,
        ),
      ),
    ),
);

it.effect("gives the model a tool's failure to read, and goes on with the same model", () =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;
    const thread = yield* threads.start({ agentId: juli.id, title: "Flights" });

    const turn = yield* settled(thread.id, "Book Sofi");

    const [failed] = toolResults(yield* threads.history(thread.id));

    assert.strictEqual(outcome(turn), "done ");
    assert.strictEqual(failed?.[0], true);
    assert.deepStrictEqual(yield* (yield* ScriptedModel.Service).models, [
      "openrouter/moonshotai/kimi-k2",
    ]);
  }).pipe(
    Effect.provide(
      threadsAmong(
        [juli],
        [
          Effect.succeed({ tool: "Book", params: { name: 5 } }),
          Effect.succeed("I couldn't book Sofi."),
        ],
        booking,
      ),
    ),
  ),
);

const Look = Tool.make("Look", {
  description: "Says which seats are free.",
  parameters: Schema.Struct({}),
  success: Schema.String,
  failureMode: "return",
}).annotate(Tool.OpenWorld, false);

const Cancel = Tool.make("Cancel", {
  description: "Cancels a traveller's seat.",
  parameters: Schema.Struct({ name: Schema.String }),
  success: Schema.String,
  failureMode: "return",
});

/** `Book`, `Look` and `Cancel`, each as the agent's rules let it run. */
const travel = Layer.succeed(
  Steps.Service,
  Steps.Service.of({
    stream: (_, rules, prompt, last) => {
      const toolkit = Toolkit.make(
        ToolRules.apply(Book, rules),
        ToolRules.apply(Look, rules),
        ToolRules.apply(Cancel, rules),
      );

      return toolkit.pipe(
        Effect.provide(
          toolkit.toLayer({
            Book: ({ name }) => Effect.succeed(`${name} is booked.`),
            Look: () => Effect.succeed("12A is free."),
            Cancel: ({ name }) => Effect.succeed(`${name} is cancelled.`),
          }),
        ),
        Effect.map((ready) => Steps.streamWith(ready)(prompt, last)),
        Stream.unwrap,
      );
    },
  }),
);

const careful = Agent.make({
  id: AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000004"),
  name: "Careful",
  rules: { Cancel: "never" },
});

/** Waits until a turn waits on you. */
const waiting = (threadId: ThreadId, turnId: TurnId) =>
  Effect.gen(function* () {
    const threads = yield* Threads.Service;

    const found = yield* threads.watch(threadId).pipe(
      Stream.map(({ turns }) => Array.findFirst(turns, ({ id }) => id === turnId)),
      Stream.filter((turn) => Option.isSome(turn) && turn.value.status === "waiting"),
      Stream.runHead,
    );

    return yield* Effect.fromOption(Option.flatten(found)).pipe(Effect.orDie);
  });

it.effect(
  "parks a turn on a call its agent's rules ask about, after running the allowed calls and refusing the others",
  () =>
    Effect.gen(function* () {
      const store = yield* ThreadStore.Service;
      const approvals = yield* Approvals.Service;
      const model = yield* ScriptedModel.Service;

      const { thread, turnId } = yield* Effect.gen(function* () {
        const threads = yield* Threads.Service;
        const started = yield* threads.start({ agentId: careful.id, title: "Flights" });
        const posted = yield* post(started.id, "Book Sofi");

        yield* waiting(started.id, posted.turnId);

        return { thread: started, turnId: posted.turnId };
      }).pipe(Effect.provide(Threads.layer));

      // A restart leaves a waiting turn to its approvals, without asking the model again.
      yield* Effect.provide(Effect.yieldNow, Threads.layer);

      const [, step] = yield* store.history(thread.id);

      assert.deepStrictEqual(
        Array.map(yield* store.turns(thread.id), ({ status }) => status),
        ["waiting"],
      );
      assert.deepStrictEqual(step?.parts, [
        { type: "text", text: "Booking Sofi." },
        { type: "tool-call", id: "call-1-1", name: "Look", params: {} },
        { type: "tool-call", id: "call-1-2", name: "Book", params: { name: "Sofi" } },
        { type: "tool-call", id: "call-1-3", name: "Cancel", params: { name: "Juli" } },
        {
          type: "tool-result",
          id: "call-1-1",
          name: "Look",
          isFailure: false,
          result: "12A is free.",
        },
        {
          type: "tool-result",
          id: "call-1-3",
          name: "Cancel",
          isFailure: true,
          result: "This agent's rules don't allow this tool. It did not run.",
        },
      ]);
      assert.deepStrictEqual(
        Array.map(yield* approvals.pending, ({ requester, call, reason }) => ({
          requester,
          call,
          reason,
        })),
        [
          {
            requester: Requester.cases.Agent.make({ agentId: careful.id, turnId }),
            call: { name: "Book", params: { name: "Sofi" }, callId: "call-1-2" },
            reason: "Booking Sofi.",
          },
        ],
      );
      assert.strictEqual((yield* model.prompts).length, 1);

      // Stopped while it waits, the turn's asked call answers the next prompt that it never ran.
      yield* Effect.gen(function* () {
        const threads = yield* Threads.Service;

        yield* threads.stop(thread.id);
        yield* settled(thread.id, "Never mind");
      }).pipe(Effect.provide(Threads.layer));

      const [, next] = yield* model.prompts;

      const results = Array.flatMap(next?.content ?? [], (message) =>
        message.role === "tool" ? message.content : [],
      );

      assert.deepStrictEqual(
        Array.map(results, (part) =>
          part.type === "tool-result" ? [part.id, part.isFailure] : [],
        ),
        [
          ["call-1-1", false],
          ["call-1-3", true],
          ["call-1-2", true],
        ],
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(travel, Approvals.layer).pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              SqliteDatabase.layer({ filename: ":memory:" }),
              agentsOnly(careful),
              ScriptedModel.layer([
                Effect.succeed({
                  text: "Booking Sofi.",
                  calls: [
                    { tool: "Look", params: {} },
                    { tool: "Book", params: { name: "Sofi" } },
                    { tool: "Cancel", params: { name: "Juli" } },
                  ],
                }),
                Effect.succeed("Okay."),
              ]),
              layerWebCrypto,
            ),
          ),
        ),
      ),
    ),
);
