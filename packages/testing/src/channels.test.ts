import { assert, it } from "@effect/vitest";
import { Approvals } from "@goodbots/core/approvals";
import { Channels } from "@goodbots/core/channels";
import { ChannelWords } from "@goodbots/core/channel-words";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Search } from "@goodbots/core/search";
import { Steps } from "@goodbots/core/steps";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Agent, AgentId } from "@goodbots/domain/agent";
import { ChannelId, PostId } from "@goodbots/domain/channel";
import { textOf } from "@goodbots/domain/message";
import { Array, Effect, Layer, Option, Stream } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { agentsOnly, install, noPages, randal } from "./fixtures.ts";
import { ScriptedModel } from "./scripted-model.ts";

const telegram = ChannelId.make("telegram");
const nina = Agent.make({ id: AgentId.make("nina"), name: "Nina" });

const words = Layer.succeed(ChannelWords.Service, ChannelWords.Service.of({ app: "goodbots" }));

const channelsWith = (replies: Parameters<typeof ScriptedModel.layer>[0]) =>
  Channels.layer.pipe(
    Layer.provideMerge(Threads.layer),
    Layer.provideMerge(
      Layer.merge(
        Steps.layer.pipe(Layer.provide(Layer.merge(Projects.layer, Memories.layer))),
        Approvals.layer,
      ),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        // The script answers messages, not the asking for a title.
        Layer.merge(agentsOnly(randal, nina), install({ titleModel: "off" })),
        ScriptedModel.layer(replies),
        Search.off,
        noPages,
        words,
        layerWebCrypto,
      ),
    ),
  );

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
  hasFile: false,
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

it.effect("stops the agent on /stop, and says when nothing runs", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;

    yield* link;

    const idle = yield* channels.hear(writes(1, "/stop"));

    yield* channels.hear(writes(2, "Go"));

    const stopped = yield* channels.hear(writes(3, "/stop"));

    yield* workDone;

    assert.deepStrictEqual(idle, Option.some("Nothing runs in this thread."));
    assert.deepStrictEqual(stopped, Option.none());
  }).pipe(Effect.provide(channelsWith([Effect.never]))),
);

it.effect("leaves out what isn't your own text, and says so", () =>
  Effect.gen(function* () {
    const channels = yield* Channels.Service;
    const threads = yield* Threads.Service;

    yield* link;

    const photo = yield* channels.hear({ ...writes(1, "Look"), hasFile: true });
    const passedOn = yield* channels.hear({ ...writes(2, "Open this"), isForwarded: true });

    assert.include(Option.getOrThrow(photo), "only text");
    assert.include(Option.getOrThrow(passedOn), "only what you write yourself");
    assert.deepStrictEqual(yield* threads.list, []);
  }).pipe(Effect.provide(channelsWith([]))),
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
