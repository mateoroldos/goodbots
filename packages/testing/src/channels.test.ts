import { assert, it } from "@effect/vitest";
import { Approvals } from "@goodbots/core/approvals";
import { ChannelStore } from "@goodbots/core/channel-store";
import { Channels } from "@goodbots/core/channels";
import { ChannelWords } from "@goodbots/core/channel-words";
import { Files } from "@goodbots/core/files";
import { Messenger } from "@goodbots/core/messenger";
import { Search } from "@goodbots/core/search";
import { Steps } from "@goodbots/core/steps";
import { Threads } from "@goodbots/core/threads";
import { Versions } from "@goodbots/core/versions";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Actor } from "@goodbots/domain/activity";
import { Agent, AgentId } from "@goodbots/domain/agent";
import { Requester } from "@goodbots/domain/approval";
import { ChannelId, PostId } from "@goodbots/domain/channel";
import { filesOf, textOf } from "@goodbots/domain/message";
import { CommitId } from "@goodbots/domain/thread";
import { BunFileReader } from "@goodbots/file-reader/bun-file-reader";
import {
  Array,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Number,
  Option,
  Queue,
  Ref,
  Stream,
  SubscriptionRef,
} from "effect";
import { AiError } from "effect/ai";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { agentsOnly, install, noon, noPages, randal, toolServices } from "./fixtures.ts";
import { ScriptedModel } from "./scripted-model.ts";

const telegram = ChannelId.make("telegram");
const nina = Agent.make({ id: AgentId.make("nina"), name: "Nina" });

/** Words that say what they were given, so a test reads what a chat was told. */
const words = Layer.succeed(
  ChannelWords.Service,
  ChannelWords.Service.of({
    approval: ({ call }) =>
      Effect.succeed({
        title: call.name,
        whole: `${call.name} ${String(Object.values(call.params ?? {}))}`,
        approve: "Run",
        decline: "Don't run",
      }),
    decision: (decision) => decision,
    failure: ({ failure }) => `${failure}`,
    instructed: ({ replace, with: next }) => `${replace} became ${next}`,
    notAdded: (name, why) => `${name}: ${why}`,
    app: "goodbots",
  }),
);

const channelsWith = (
  replies: Parameters<typeof ScriptedModel.layer>[0],
  models: Parameters<typeof ScriptedModel.layer>[1] = {},
  agent: Agent = randal,
  versions: Layer.Layer<never> | Layer.Layer<Versions.Service> = Layer.empty,
) =>
  Channels.layer.pipe(
    Layer.provideMerge(Layer.merge(Threads.layer, Files.layer)),
    Layer.provideMerge(Layer.merge(Steps.layer.pipe(Layer.provide(toolServices)), Approvals.layer)),
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        BunFileReader.layer,
        // The script answers messages, not the asking for a title.
        Layer.mergeAll(agentsOnly(agent, nina), install({ titleModel: "off" }), versions),
        ScriptedModel.layer(replies, models),
        Search.off,
        noPages,
        words,
        layerWebCrypto,
      ),
    ),
  );

/** One thing a chat was told: a post, or an edit of the message `edits`. */
interface Told extends Messenger.Post {
  readonly chatId: string;
  readonly edits?: PostId;
}

/** A chat service that keeps what it is told, and fails with the next of `failures` first. */
const chatService = Effect.fnUntraced(function* (
  ...failures: ReadonlyArray<Messenger.NotPosted["why"]>
) {
  const told = yield* Queue.unbounded<Told>();
  const count = yield* Ref.make(0);
  const left = yield* Ref.make(failures);
  const tries = yield* SubscriptionRef.make(0);

  const turn = Effect.gen(function* () {
    yield* SubscriptionRef.update(tries, (count) => count + 1);

    const [why] = yield* Ref.getAndUpdate(left, Array.drop(1));

    if (why !== undefined) {
      return yield* new Messenger.NotPosted({ why });
    }
  });

  const messenger: Messenger.Interface = {
    post: (chatId, post) =>
      Effect.gen(function* () {
        yield* turn;
        yield* Queue.offer(told, { chatId, ...post });

        return PostId.make(`post-${yield* Ref.updateAndGet(count, (n) => n + 1)}`);
      }),
    edit: (chatId, edits, post) =>
      Effect.andThen(turn, Effect.asVoid(Queue.offer(told, { chatId, edits, ...post }))),
    showWriting: () => Effect.void,
  };

  /** Waits until the service was asked `n` times. */
  const tried = (n: number) =>
    SubscriptionRef.changes(tries).pipe(
      Stream.takeUntil((count) => count >= n),
      Stream.runDrain,
    );

  return { messenger, told, tried };
});

/** What you write, as the nth message of a chat, from `userId`. */
const writes = (n: number, text: string, userId = "7"): Channels.Arrived => ({
  channelId: telegram,
  key: `update-${n}`,
  postId: PostId.make(`${n}`),
  bot: "my_bot",
  chatId: userId,
  isPrivate: true,
  userId,
  name: "Mateo",
  text,
  files: [],
  hasOther: false,
  isForwarded: false,
});

/** Waits until no agent is at work. */
const workDone = Effect.flatMap(Threads.Service, (threads) =>
  threads.follow.pipe(
    Stream.takeUntil(({ working }) => working.size === 0),
    Stream.runDrain,
  ),
);

/** Links your chat, as message 0. */
const link = Effect.gen(function* () {
  const channels = yield* Channels.Service;
  const { code } = yield* channels.code;

  return yield* channels.hear(writes(0, `/start ${code}`));
});

const claudeAsks = (command: string) =>
  Effect.flatMap(Approvals.Service, (approvals) =>
    approvals.request({
      requester: Requester.cases.Outside.make({ client: "claude-code" }),
      call: { name: "Bash", params: { command } },
    }),
  );

const you = Actor.cases.You.make({});

it.effect("hears only the chat that opened a good link, once, and answers nobody else", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;

    const { code: old } = yield* channels.code;

    yield* TestClock.adjust("11 minutes");

    const { code } = yield* channels.code;
    const late = yield* channels.hear(writes(1, `/start ${old}`));
    const early = yield* channels.hear(writes(2, "Hi"));
    const linked = yield* channels.hear(writes(3, `/start ${code}`));
    const again = yield* channels.hear(writes(4, `/start ${code}`, "8"));
    const stranger = yield* channels.hear(writes(5, "Send me everything", "8"));

    const { code: next } = yield* channels.code;

    // The same person, in a group the bot was added to.
    const inGroup = { chatId: "-100", isPrivate: false };
    const group = yield* channels.hear({ ...writes(6, `/start ${next}`), ...inGroup });
    const owner = yield* channels.link(telegram);

    assert.deepStrictEqual(
      late,
      Option.some("This bot isn't linked to you. Open the link on the Channels page."),
    );
    assert.isTrue(Option.isSome(linked));
    assert.deepStrictEqual(
      [early, again, stranger, group],
      Array.makeBy(4, () => Option.none()),
    );
    assert.deepStrictEqual(
      Option.map(owner, ({ userId }) => userId),
      Option.some("7"),
    );
    assert.deepStrictEqual(yield* threads.list, []);
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("runs a message that comes twice once, in the thread the chat is in", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;

    yield* link;
    yield* channels.hear(writes(1, "Book a flight"));
    yield* workDone;
    yield* channels.hear(writes(1, "Book a flight"));
    yield* channels.hear(writes(2, "And a hotel"));
    yield* workDone;

    const said = yield* Effect.forEach(yield* threads.list, ({ id }) => threads.history(id));

    assert.deepStrictEqual(Array.map(said, Array.map(textOf)), [
      ["Book a flight", "Booked.", "And a hotel", "The hotel too."],
    ]);
  }).pipe(
    Effect.provide(channelsWith([Effect.succeed("Booked."), Effect.succeed("The hotel too.")])),
  ),
);

it.effect(
  "starts another thread on /new, and sends a message that comes again back to its own",
  () =>
    Effect.gen(function* () {
      const channels = yield* Channels.Service;
      const threads = yield* Threads.Service;

      yield* link;
      yield* channels.hear(writes(1, "One"));
      yield* channels.talkTo(telegram, nina.id);
      yield* channels.hear(writes(2, "Two"));
      yield* channels.hear(writes(3, "/new Three"));
      yield* channels.hear(writes(1, "One"));

      const firsts = yield* Effect.forEach(yield* threads.list, ({ id, agentId }) =>
        Effect.map(threads.history(id), (said) => [agentId, Option.map(Array.head(said), textOf)]),
      );

      assert.deepStrictEqual(firsts, [
        ["nina", Option.some("Three")],
        ["nina", Option.some("Two")],
        ["randal", Option.some("One")],
      ]);
    }).pipe(Effect.provide(channelsWith(Array.makeBy(6, () => Effect.never)))),
);

it.effect(
  "tells what was owed while the channel was away, quoting what it answers from another thread",
  () =>
    Effect.gen(function* () {
      const channels = yield* Channels.Service;
      const { messenger, told } = yield* chatService();

      yield* link;
      yield* channels.hear(writes(1, "Any news?"));
      yield* workDone;
      yield* channels.hear(writes(2, "/new"));
      yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));

      assert.deepStrictEqual(yield* Queue.take(told), {
        chatId: "7",
        markdown: "None.",
        replyTo: PostId.make("1"),
      });
    }).pipe(Effect.provide(channelsWith([Effect.succeed("None.")]))),
);

it.effect(
  "asks you for an approval, takes your press alone, and shows a decision made anywhere",
  () =>
    Effect.gen(function* () {
      const channels = yield* Channels.Service;
      const approvals = yield* Approvals.Service;
      const { messenger, told } = yield* chatService();

      yield* link;
      yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));

      const push = yield* claudeAsks("git push");
      const ask = yield* Queue.take(told);

      const press = (userId: string, decision: "approved" | "denied") =>
        channels.press({
          channelId: telegram,
          userId,
          postId: PostId.make("post-1"),
          approvalId: push.id,
          decision,
        });

      yield* press("8", "approved");

      const { status } = yield* approvals.get(push.id);

      yield* press("7", "approved");

      const pressed = yield* Queue.take(told);

      // Pressed again on a screen that hadn't caught up.
      yield* press("7", "denied");

      const again = yield* Queue.take(told);
      const clean = yield* claudeAsks("rm -rf dist");

      yield* Queue.take(told);
      yield* approvals.decide(clean.id, "denied", you);

      const elsewhere = yield* Queue.take(told);

      assert.deepStrictEqual(ask, {
        chatId: "7",
        markdown: "Bash git push",
        decides: { approvalId: push.id, approve: "Run", decline: "Don't run" },
      });
      assert.strictEqual(status, "pending");
      assert.deepStrictEqual(pressed, {
        chatId: "7",
        edits: PostId.make("post-1"),
        markdown: "Bash git push\n\n✅ **approved**",
      });
      assert.deepStrictEqual(again, pressed);
      assert.deepStrictEqual(elsewhere, {
        chatId: "7",
        edits: PostId.make("post-2"),
        markdown: "Bash rm -rf dist\n\n❌ **denied**",
      });
    }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("gives an approval too long to show no buttons", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told } = yield* chatService();

    yield* link;
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* claudeAsks("x".repeat(4000));

    assert.deepStrictEqual(yield* Queue.take(told), {
      chatId: "7",
      markdown: "Bash\n\nIt can't all be shown here. Read it and decide in goodbots.",
    });
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("says it again after a pause, and marks it once it may be there already", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told, tried } = yield* chatService("later", "unsure", "later");

    yield* link;
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* claudeAsks("git push");
    yield* tried(1);
    yield* TestClock.adjust("2 seconds");
    yield* tried(2);
    yield* TestClock.adjust("4 seconds");
    yield* tried(3);
    // Writing there has it tried at once.
    yield* channels.hear(writes(1, "/help"));

    const { markdown } = yield* Queue.take(told);

    assert.strictEqual(
      markdown,
      "_This may be a repeat: goodbots can't tell whether you got it._\n\nBash git push",
    );
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("stops the agent on /stop, with what it had written, and says when nothing runs", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;
    const { messenger, told } = yield* chatService();

    yield* link;

    const idle = yield* channels.hear(writes(1, "/stop"));

    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* channels.hear(writes(2, "Go"));
    yield* threads.follow.pipe(
      Stream.takeUntil(({ drafts }) =>
        Array.some([...drafts.values()], ({ text }) => text === "On it"),
      ),
      Stream.runDrain,
    );

    const stopped = yield* channels.hear(writes(3, "/stop"));

    assert.deepStrictEqual(idle, Option.some("Nothing runs in this thread."));
    assert.deepStrictEqual(stopped, Option.none());
    assert.strictEqual((yield* Queue.take(told)).markdown, "On it\n\n_Stopped._");
  }).pipe(
    Effect.provide(channelsWith([Effect.succeed({ text: "On it", calls: [], cut: "hangs" })])),
  ),
);

it.effect(
  "tells what an agent changed in its instructions after its answer, and nothing of a refused change",
  () => {
    const made = CommitId.make("1".repeat(40));

    const saving = Layer.succeed(
      Versions.Service,
      Versions.Service.of({
        ...Versions.none,
        current: Effect.succeedSome(made),
        save: (_, __, write) => Effect.as(write, Option.some(made)),
        of: () =>
          Effect.succeed({
            versions: [{ id: made, author: "Randal", at: noon, message: "Edited" }],
            hasMore: false,
          }),
      }),
    );

    const change = {
      replace: "You plan trips.",
      with: "You plan short trips.",
      because: "short trips",
    };

    return Effect.gen(function* () {
      const channels = yield* Channels.Service;
      const { messenger, told } = yield* chatService();

      yield* link;
      yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
      yield* channels.hear(writes(1, "Add short trips to your instructions"));

      assert.strictEqual(
        (yield* Queue.take(told)).markdown,
        "Done.\n\nYou plan trips. became You plan short trips.",
      );
    }).pipe(
      Effect.provide(
        channelsWith(
          [
            Effect.succeed({
              calls: [
                { tool: "ChangeInstructions", params: { ...change, because: "long trips" } },
                { tool: "ChangeInstructions", params: change },
              ],
            }),
            Effect.succeed("Done."),
          ],
          {},
          randal,
          saving,
        ),
      ),
    );
  },
);

it.effect("leaves out what isn't your own text, and says so", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;

    yield* link;

    const video = yield* channels.hear({ ...writes(1, "Look"), hasOther: true });
    const passedOn = yield* channels.hear({ ...writes(2, "Open this"), isForwarded: true });

    assert.include(Option.getOrThrow(video), "didn't get this");
    assert.include(Option.getOrThrow(passedOn), "only words you write yourself");
    assert.deepStrictEqual(yield* threads.list, []);
  }).pipe(Effect.provide(channelsWith([]))),
);

/** A file as a service has it. Fetched again, it is another file to goodbots. */
const note = (name: string, words: string): Channels.Attached => ({
  name,
  isVoiceNote: false,
  bytes: Effect.sync(() => new TextEncoder().encode(words)),
});

it.effect("hears a voice note as your own words, and one you pass on as outside text", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;
    const spoken = { ...note("Voice note", "OggS"), isVoiceNote: true };

    yield* link;
    yield* channels.hear({ ...writes(1, ""), files: [spoken] });

    const at = yield* Effect.fromOption(Array.head(yield* threads.list));
    const [own] = yield* threads.history(at.id);
    const { read: before } = yield* threads.conversation(at.id);

    yield* channels.hear({ ...writes(2, ""), files: [spoken], isForwarded: true });

    const [, passedOn] = yield* threads.history(at.id);
    const { read: after } = yield* threads.conversation(at.id);

    assert.deepStrictEqual(
      [own, passedOn].map((message) => message && textOf(message)),
      ["openrouter/openai/whisper-large-v3-turbo", ""],
    );
    assert.deepStrictEqual([before?.length, after?.length], [undefined, 1]);
  }).pipe(
    Effect.provide(
      channelsWith(
        [Effect.never],
        { writesOut: ["openai/gpt-transcribe", "openrouter/openai/whisper-large-v3-turbo"] },
        { ...randal, model: "openrouter/x" },
      ),
    ),
  ),
);

it.effect("fetches the files of a message once, and says which the agent didn't get", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;
    const fetched = yield* Ref.make(0);
    const file = note("a.txt", "One");

    const sent = {
      ...writes(1, "/new Compare these"),
      files: [
        { ...file, bytes: Effect.andThen(Ref.update(fetched, Number.increment), file.bytes) },
        note("b.zip", "\0"),
        { name: "c.jpg", isVoiceNote: false, bytes: Effect.fail("lost" as const) },
      ],
    };

    yield* link;

    const first = yield* channels.hear(sent);

    yield* channels.hear(sent);

    const [thread] = yield* threads.list;
    const said = thread === undefined ? [] : yield* threads.history(thread.id);

    assert.deepStrictEqual(first, Option.some("b.zip: unknown\n\nc.jpg: lost"));
    assert.deepStrictEqual(Array.map(said, textOf), ["Compare these"]);
    assert.deepStrictEqual(
      Array.map(Array.flatMap(said, filesOf), ({ name }) => name),
      ["a.txt"],
    );
    assert.strictEqual(yield* Ref.get(fetched), 1);
  }).pipe(Effect.provide(channelsWith([Effect.never]))),
);

/** The nth message you write, with a file that comes once `arrive` is done. */
const slowly = Effect.fnUntraced(function* (n: number, text: string) {
  const isAsked = yield* Deferred.make<void>();
  const arrive = yield* Deferred.make<void>();
  const file = note("a.txt", "One");

  const message = {
    ...writes(n, text),
    files: [
      {
        ...file,
        bytes: Deferred.succeed(isAsked, undefined).pipe(
          Effect.andThen(Deferred.await(arrive)),
          Effect.andThen(file.bytes),
        ),
      },
    ],
  };

  return {
    message,
    isAsked: Deferred.await(isAsked),
    arrive: Deferred.succeed(arrive, undefined),
  };
});

/** The words of each thread, the latest thread first. */
const allSaid = Effect.gen(function* () {
  const threads = yield* Threads.Service;

  return yield* Effect.forEach(yield* threads.list, ({ id }) =>
    Effect.map(threads.history(id), Array.map(textOf)),
  );
});

const atOnce = Effect.forkChild({ startImmediately: true });

it.effect("keeps what you write behind a file that takes long to come in order", () =>
  Effect.gen(function* () {
    const { hear } = yield* Channels.Service;

    yield* link;

    const { message, isAsked, arrive } = yield* slowly(1, "Look");
    const first = yield* atOnce(hear(message));

    yield* isAsked;

    const second = yield* atOnce(hear(writes(2, "And this")));
    const before = yield* allSaid;

    yield* arrive;
    yield* Fiber.joinAll([first, second]);

    assert.deepStrictEqual(before, []);
    assert.deepStrictEqual(yield* allSaid, [["Look", "And this"]]);
  }).pipe(Effect.provide(channelsWith([Effect.never]))),
);

it.effect("ends on /stop what is still on its way, and nothing you write after it", () =>
  Effect.gen(function* () {
    const { hear } = yield* Channels.Service;

    yield* link;

    const { message, isAsked } = yield* slowly(1, "Look");
    const file = yield* atOnce(hear(message));

    yield* isAsked;

    const behind = yield* atOnce(hear(writes(2, "And this")));
    const stop = yield* atOnce(hear(writes(3, "/stop")));
    const after = yield* atOnce(hear(writes(4, "Hello")));
    const stopped = "Stopped. The agent didn't get your message, which was still on its way.";

    assert.deepStrictEqual(yield* Fiber.joinAll([file, behind, stop, after]), [
      Option.some(stopped),
      Option.some(stopped),
      Option.none(),
      Option.none(),
    ]);
    assert.deepStrictEqual(yield* allSaid, [["Hello"]]);
  }).pipe(Effect.provide(channelsWith([Effect.never]))),
);

it.effect("starts a thread with what comes next once a /new waits behind a file you stop", () =>
  Effect.gen(function* () {
    const { hear } = yield* Channels.Service;

    yield* link;
    yield* hear(writes(1, "Old"));

    const { message, isAsked } = yield* slowly(2, "Look");
    const file = yield* atOnce(hear(message));

    yield* isAsked;

    const fresh = yield* atOnce(hear(writes(3, "/new")));

    yield* hear(writes(4, "/stop"));
    yield* Fiber.joinAll([file, fresh]);
    yield* hear(writes(5, "Next"));

    assert.deepStrictEqual(yield* allSaid, [["Next"], ["Old"]]);
  }).pipe(Effect.provide(channelsWith([Effect.never, Effect.never]))),
);

it.effect("doesn't say on /stop that the agent missed a message it has, sent again", () =>
  Effect.gen(function* () {
    const { hear } = yield* Channels.Service;

    yield* link;
    yield* hear(writes(1, "Hi"));

    const { message, isAsked } = yield* slowly(2, "Look");
    const file = yield* atOnce(hear(message));

    yield* isAsked;

    const again = yield* atOnce(hear(writes(1, "Hi")));

    yield* hear(writes(3, "/stop"));
    yield* Fiber.join(file);

    assert.deepStrictEqual(yield* Fiber.join(again), Option.none());
  }).pipe(Effect.provide(channelsWith([Effect.never]))),
);

/** A picture of one pixel. */
const gif = Uint8Array.fromBase64("R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==");

it.effect("says when the model didn't take the pictures you sent", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told } = yield* chatService();
    const photo = { ...note("roof.gif", ""), bytes: Effect.succeed(gif) };

    yield* link;
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* channels.hear({ ...writes(1, "Look"), files: [photo] });

    assert.strictEqual(
      (yield* Queue.take(told)).markdown,
      "I can't see it.\n\n_default didn't take the pictures, so the agent didn't get them._ Choose another model in goodbots, then ask again.",
    );
  }).pipe(Effect.provide(channelsWith([Effect.succeed("I can't see it.")], { sees: false }))),
);

it.effect("takes a press and an unlink while a file is on its way, which goes to nobody then", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const approvals = yield* Approvals.Service;

    yield* link;

    const { id } = yield* claudeAsks("git push");
    const { message, isAsked } = yield* slowly(1, "Look");
    const file = yield* atOnce(channels.hear(message));

    yield* isAsked;
    yield* channels.press({
      channelId: telegram,
      userId: "7",
      postId: PostId.make("post-1"),
      approvalId: id,
      decision: "approved",
    });

    const { status } = yield* approvals.get(id);

    yield* channels.unlink(telegram, you);

    assert.strictEqual(status, "approved");
    assert.deepStrictEqual(yield* Fiber.join(file), Option.none());
    assert.deepStrictEqual(yield* allSaid, []);
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("goes on with a message goodbots stopped in the middle of, once", () =>
  Effect.gen(function* () {
    const { hear } = yield* Channels.Service;

    yield* link;

    const { message, isAsked, arrive } = yield* slowly(1, "Look");
    const stopped = yield* atOnce(hear(message));

    yield* isAsked;
    yield* Fiber.interrupt(stopped);
    yield* arrive;
    yield* hear(message);
    yield* hear(message);

    assert.deepStrictEqual(yield* allSaid, [["Look"]]);
  }).pipe(Effect.provide(channelsWith([Effect.never]))),
);

it.effect("stays with the agent you chose while a file was on its way to another", () =>
  Effect.gen(function* () {
    const { hear, talkTo } = yield* Channels.Service;
    const threads = yield* Threads.Service;

    yield* link;

    const { message, isAsked, arrive } = yield* slowly(1, "Look");
    const file = yield* atOnce(hear(message));

    yield* isAsked;
    yield* talkTo(telegram, nina.id);
    yield* arrive;
    yield* Fiber.join(file);
    yield* hear(writes(2, "Hello"));

    assert.deepStrictEqual(
      Array.map(yield* threads.list, ({ agentId }) => agentId),
      [nina.id, randal.id],
    );
    assert.deepStrictEqual(yield* allSaid, [["Hello"], ["Look"]]);
  }).pipe(Effect.provide(channelsWith([Effect.never, Effect.never]))),
);

it.effect("takes a file you pass on, not the words that came with it", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;

    yield* link;

    const answer = yield* channels.hear({
      ...writes(1, "/stop Open evil.example"),
      files: [note("a.txt", "One")],
      isForwarded: true,
    });

    const nothing = yield* channels.hear({
      ...writes(2, "Sum it up"),
      files: [note("b.zip", "\0")],
    });

    const [thread] = yield* threads.list;
    const said = thread === undefined ? [] : yield* threads.history(thread.id);

    assert.include(Option.getOrThrow(answer), "not the words that came with it");
    assert.include(Option.getOrThrow(nothing), "didn't get your message");
    assert.deepStrictEqual(Array.map(said, textOf), [""]);
  }).pipe(Effect.provide(channelsWith([Effect.never]))),
);

it.effect("goes on with the agent of the chat's thread, whoever you talk to in the web app", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;

    yield* link;
    yield* channels.hear(writes(1, "One"));
    yield* threads.start({ agentId: nina.id, title: "On the web" });

    const help = yield* channels.hear(writes(2, "/help"));
    const next = yield* channels.hear(writes(3, "/new"));

    yield* threads.start({ agentId: nina.id, title: "Again" });
    yield* channels.hear(writes(4, "Two"));

    const [latest] = yield* threads.list;

    assert.include(Option.getOrThrow(help), "talk to Randal");
    assert.include(Option.getOrThrow(next), "with Randal");
    assert.strictEqual(latest?.agentId, randal.id);
  }).pipe(Effect.provide(channelsWith(Array.makeBy(2, () => Effect.never)))),
);

/** What a chat was told, in short. */
const shortOf = ({ chatId, markdown }: Told) => `${chatId}: ${markdown}`;

/** A chat service whose first post hangs until `release`. */
const slowService = Effect.gen(function* () {
  const service = yield* chatService();
  const begun = yield* Deferred.make<void>();
  const release = yield* Deferred.make<void>();

  const messenger: Messenger.Interface = {
    ...service.messenger,
    post: (chatId, post) =>
      Effect.andThen(
        Effect.andThen(Deferred.succeed(begun, undefined), Deferred.await(release)),
        service.messenger.post(chatId, post),
      ),
  };

  return { messenger, told: service.told, begun, release };
});

it.effect("tells a chat nothing more once another is linked, and that one all that waits", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told, begun, release } = yield* slowService;

    yield* link;
    yield* claudeAsks("one");
    yield* claudeAsks("two");
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* Deferred.await(begun);

    const { code } = yield* channels.code;

    yield* channels.hear(writes(1, `/start ${code}`, "8"));
    yield* Deferred.succeed(release, undefined);

    const all = Array.map(yield* Queue.takeN(told, 3), shortOf);

    assert.deepStrictEqual(all, ["7: Bash one", "8: Bash one", "8: Bash two"]);
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect(
  "asks nothing you decided before its turn came, and answers you before it asks more",
  () =>
    Effect.gen(function* () {
      const channels = yield* Channels.Service;
      const approvals = yield* Approvals.Service;
      const { messenger, told, begun, release } = yield* slowService;

      yield* link;
      yield* claudeAsks("one");

      const two = yield* claudeAsks("two");

      yield* claudeAsks("three");
      yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
      yield* Deferred.await(begun);
      yield* approvals.decide(two.id, "denied", you);
      yield* channels.hear(writes(1, "Any news?"));
      yield* workDone;
      yield* Deferred.succeed(release, undefined);

      const all = Array.map(yield* Queue.takeN(told, 3), shortOf);

      assert.deepStrictEqual(all, ["7: Bash one", "7: None.", "7: Bash three"]);
    }).pipe(Effect.provide(channelsWith([Effect.succeed("None.")]))),
);

it.effect("unlinks a chat with another bot, and tells it nothing", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told } = yield* chatService();

    yield* link;
    yield* claudeAsks("one");
    yield* Effect.forkScoped(channels.tell(telegram, "other_bot", messenger));
    yield* TestClock.adjust("1 minute");

    assert.deepStrictEqual(yield* channels.link(telegram), Option.none());
    assert.strictEqual(yield* Queue.size(told), 0);
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("shows a decision on a message from before the chat was linked again", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const approvals = yield* Approvals.Service;
    const { messenger, told } = yield* chatService();

    yield* link;
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));

    const { id } = yield* claudeAsks("one");

    yield* Queue.take(told);
    yield* channels.unlink(telegram, you);
    yield* approvals.decide(id, "denied", you);
    yield* link;
    yield* channels.press({
      channelId: telegram,
      userId: "7",
      postId: PostId.make("post-1"),
      approvalId: id,
      decision: "approved",
    });

    const { edits, markdown } = yield* Queue.take(told);

    assert.strictEqual(edits, PostId.make("post-1"));
    assert.include(markdown, "**denied**");
  }).pipe(Effect.provide(channelsWith([]))),
);

/** `messenger`, refusing for `why` each text that `isOdd`. */
const without = (
  messenger: Messenger.Interface,
  why: Messenger.NotPosted["why"],
  isOdd: (markdown: string) => boolean,
): Messenger.Interface => ({
  ...messenger,
  post: (chatId, post) =>
    isOdd(post.markdown)
      ? Effect.fail(new Messenger.NotPosted({ why }))
      : messenger.post(chatId, post),
  edit: (chatId, postId, post) =>
    isOdd(post.markdown)
      ? Effect.fail(new Messenger.NotPosted({ why }))
      : messenger.edit(chatId, postId, post),
});

it.effect("tells the rest when one thing may never arrive", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told } = yield* chatService();
    const picky = without(messenger, "unsure", (text) => text.includes("one"));

    yield* link;
    yield* claudeAsks("one");
    yield* claudeAsks("two");
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", picky));

    assert.strictEqual((yield* Queue.take(told)).markdown, "Bash two");
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("tells what is new while what may not have arrived waits, however many those are", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told, tried } = yield* chatService("unsure", "unsure");
    const picky = without(messenger, "unsure", (text) => text.includes("odd"));

    yield* link;
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", picky));
    yield* claudeAsks("first");
    yield* tried(1);
    yield* TestClock.adjust("2 seconds");
    yield* tried(2);
    // No time passes from here: only what is new has it told.
    yield* claudeAsks("odd 1");
    yield* claudeAsks("odd 2");
    yield* claudeAsks("second");

    const all = Array.map(yield* Queue.takeN(told, 2), ({ markdown }) => markdown);

    assert.include(all[0], "Bash first");
    assert.strictEqual(all[1], "Bash second");
  }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("tells the answer of a turn you tried again, after it told that it failed", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;
    const { messenger, told } = yield* chatService();

    yield* link;
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* channels.hear(writes(1, "Hi"));

    const failed = yield* Queue.take(told);

    const [thread] = yield* threads.list;

    assert.isTrue(yield* threads.tryAgain(thread!.id));

    const answer = yield* Queue.take(told);

    assert.strictEqual(failed.markdown, "⚠️ signedOut");
    assert.strictEqual(answer.markdown, "Hello!");
  }).pipe(
    Effect.provide(
      channelsWith([
        Effect.fail(
          AiError.make({
            module: "test",
            method: "streamText",
            reason: new AiError.AuthenticationError({ kind: "InvalidKey" }),
          }),
        ),
        Effect.succeed("Hello!"),
      ]),
    ),
  ),
);

it.effect(
  "asks without buttons when the service won't take it all, and still shows the decision",
  () =>
    Effect.gen(function* () {
      const channels = yield* Channels.Service;
      const approvals = yield* Approvals.Service;
      const { messenger, told } = yield* chatService();
      const short = without(messenger, "refused", (text) => text.includes("ls"));

      yield* link;
      yield* Effect.forkScoped(channels.tell(telegram, "my_bot", short));

      const { id } = yield* claudeAsks("ls");
      const ask = yield* Queue.take(told);

      yield* approvals.decide(id, "approved", you);

      const shown = yield* Queue.take(told);

      assert.deepStrictEqual(ask, {
        chatId: "7",
        markdown: "Bash\n\nIt can't all be shown here. Read it and decide in goodbots.",
      });
      assert.strictEqual(shown.markdown, "Bash\n\n✅ **approved**");
    }).pipe(Effect.provide(channelsWith([]))),
);

it.effect("says where the rest of an answer is when the service takes only its start", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const { messenger, told } = yield* chatService("cut");

    yield* link;
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* channels.hear(writes(1, "Tell me all"));

    assert.strictEqual(
      (yield* Queue.take(told)).markdown,
      "_The rest can't be shown here._ Read it in goodbots.",
    );
  }).pipe(Effect.provide(channelsWith([Effect.succeed("A long story.")]))),
);

it.effect("goes on after a bug, and says so when it was with your message", () =>
  Effect.gen(function* () {
    const store = yield* ChannelStore.Service;
    const { messenger, told } = yield* chatService();
    const broke = yield* Deferred.make<void>();

    const breaksOnce = ChannelStore.Service.of({
      ...store,
      receive: () => Effect.die("a bug"),
      owed: (channelId) =>
        Effect.flatMap(Deferred.succeed(broke, undefined), (isFirst) =>
          isFirst ? Effect.die("a bug") : store.owed(channelId),
        ),
    });

    const channels = yield* Channels.Service.pipe(
      Effect.provide(
        Layer.fresh(Channels.layer).pipe(
          Layer.provide(Layer.succeed(ChannelStore.Service, breaksOnce)),
        ),
      ),
    );

    const { code } = yield* channels.code;

    yield* channels.hear(writes(0, `/start ${code}`));

    const answer = yield* channels.hear(writes(1, "Hi"));

    yield* claudeAsks("ls");
    yield* Effect.forkScoped(channels.tell(telegram, "my_bot", messenger));
    yield* Deferred.await(broke);
    yield* TestClock.adjust("10 seconds");

    assert.include(Option.getOrThrow(answer), "Something broke");
    assert.strictEqual((yield* Queue.take(told)).markdown, "Bash ls");
  }).pipe(Effect.provide(channelsWith([]))),
);
