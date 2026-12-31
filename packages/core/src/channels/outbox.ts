import type { ChannelId, LinkedChat, PostId } from "@goodbots/domain/channel";
import type { ApprovalId } from "@goodbots/domain/approval";
import type { Message } from "@goodbots/domain/message";
import { Author, textOf } from "@goodbots/domain/message";
import type { Turn } from "@goodbots/domain/turn";
import { Array, Duration, Effect, Option, Stream, SubscriptionRef } from "effect";
import type { ActivityLog } from "../activity/activity-log.ts";
import type { Approvals } from "../approvals/approvals.ts";
import type { Threads } from "../threads/threads.ts";
import { InstructionTools } from "../tools/instruction-tools.ts";
import type { ChannelStore, Topic } from "./channel-store.ts";
import type { ChannelWords } from "./channel-words.ts";
import type { NotPosted, Post } from "./messenger.ts";
import { Messenger } from "./messenger.ts";

/** What the outbox reads what is owed from. */
export interface Sources {
  readonly store: ChannelStore.Interface;
  readonly threads: Threads.Interface;
  readonly approvals: Approvals.Interface;
  readonly words: ChannelWords.Interface;
  readonly log: ActivityLog.Interface;
  /** Counts what you did in a chat. */
  readonly heard: SubscriptionRef.SubscriptionRef<number>;
}

/** The most characters of an approval to read on a phone. A longer one is decided in the web app. */
const most = 3000;

/** How long goodbots waits before it tries to say something again: longer each time, up to `last`. */
const pause = { first: Duration.seconds(2), last: Duration.minutes(5) };

/** How long a chat shows that an agent is writing, once told. */
const writingLasts = Duration.seconds(4);

/** What a round of telling left. */
interface Untold {
  /** What may not have arrived. */
  readonly unsure: ReadonlySet<Topic>;
  /** All the chat was owed when the round last looked. */
  readonly known: ReadonlySet<Topic>;
}

const repeated = "_This may be a repeat: goodbots can't tell whether you got it._";

/** `parts` as paragraphs, without those that say nothing. */
const paragraphs = (...parts: ReadonlyArray<string | undefined>) =>
  Array.join(
    Array.filter(parts, (part): part is string => part !== undefined && part !== ""),
    "\n\n",
  );

/** All an agent wrote in a turn, what it changed in its instructions, and how the turn ended when it isn't done. */
const answerOf = (turn: Turn, messages: ReadonlyArray<Message>, words: ChannelWords.Interface) => {
  const written = Array.filter(
    messages,
    ({ turnId, author }) => turnId === turn.id && Author.guards.Agent(author),
  );

  const isCut = Array.some(written, ({ parts }) =>
    Array.some(parts, (part) => part.type === "text" && part.isCut === true),
  );

  const blind = Array.findLast(
    Array.flatMap(written, ({ parts }) => parts),
    (part) => part.type === "unseen",
  );

  return paragraphs(
    ...Array.map(written, (message) => textOf(message).trim()),
    // In goodbots' words: an agent can say it changed something, and not have.
    ...Array.map(
      Array.flatMap(written, ({ parts }) => InstructionTools.changesIn(parts)),
      words.instructed,
    ),
    isCut ? "_Cut short: the model reached its limit for one reply._" : undefined,
    Option.match(blind, {
      onNone: () => undefined,
      onSome: ({ model }) =>
        `_${model} didn't take the pictures, so the agent didn't get them._ Choose another model in ${words.app}, then ask again.`,
    }),
    turn.status === "failed" ? `⚠️ ${words.failure(turn)}` : undefined,
    turn.status === "interrupted" ? "_Stopped._" : undefined,
  );
};

/** What `owed` is about. */
const topicsOf = ({ decided, turns, pending }: ChannelStore.Owed): ReadonlyArray<Topic> => [
  ...Array.map(decided, ({ approvalId }) => approvalId),
  ...Array.map(turns, ({ turnId }) => turnId),
  ...pending,
];

/** `posted`, or `next` when it wasn't for `why`. */
const orElse = <A>(
  posted: Effect.Effect<A, NotPosted>,
  why: NotPosted["why"],
  next: Effect.Effect<A, NotPosted>,
) =>
  Effect.catchIf(
    posted,
    (error) => error.why === why,
    () => next,
  );

/**
 * Tells the linked chat of `channelId` all it is owed, now and after each change, one at a time. What fails is tried
 * again after a pause, or at once when you do something in the chat, which is how you unblock goodbots there, or when
 * there is something new to tell.
 */
export const run = (
  channelId: ChannelId,
  messenger: Messenger.Interface,
  { store, threads, approvals, words, log, heard }: Sources,
): Effect.Effect<never> => {
  /**
   * Posts `post` about `topic`, and gives where it is. Noted before, so a crash in between shows. One the service won't
   * take gives way to `instead`, and then to nothing. Run it uninterruptible up to where its end is noted, so goodbots
   * itself never stops in between.
   */
  const say = Effect.fnUntraced(function* (
    { chatId }: LinkedChat,
    topic: Topic,
    post: Post,
    instead: string,
  ) {
    const mayBeThere = yield* store.telling(channelId, topic);

    const write = (markdown: string) => messenger.post(chatId, { markdown });

    const markdown = mayBeThere ? paragraphs(repeated, post.markdown) : post.markdown;
    const first = messenger.post(chatId, { ...post, markdown });

    // You may have deleted the message it quotes.
    const posted = post.replyTo === undefined ? first : orElse(first, "refused", write(markdown));

    const ended = orElse(
      posted,
      "cut",
      Effect.mapError(
        write(`_The rest can't be shown here._ Read it in ${words.app}.`),
        () => new Messenger.NotPosted({ why: "unsure" }),
      ),
    );

    return yield* orElse(ended, "refused", write(instead)).pipe(
      Effect.asSome,
      Effect.catchTag("NotPosted", (error) =>
        error.why === "refused"
          ? Effect.as(
              Effect.logError(`${channelId} took no message about ${topic}`),
              Option.none<PostId>(),
            )
          : Effect.andThen(
              // A post that may be there from an earlier try stays noted.
              error.why === "later" && !mayBeThere ? store.untold(channelId, topic) : Effect.void,
              Effect.fail(error),
            ),
      ),
    );
  });

  const decided = Effect.fnUntraced(function* (
    { chatId }: LinkedChat,
    { approvalId, postId }: ChannelStore.Owed["decided"][number],
  ) {
    const approval = yield* Effect.orDie(approvals.get(approvalId));
    const { title, whole } = yield* words.approval(approval);

    const decision =
      approval.status === "approved"
        ? `✅ **${words.decision("approved")}**`
        : `❌ **${words.decision("denied")}**`;

    const show = (text: string) =>
      messenger.edit(chatId, postId, { markdown: paragraphs(text, decision) });

    // Without room for both, the decision matters more than all it was about.
    const shown = orElse(show(whole.length > most ? title : whole), "refused", show(title));

    // The message is gone, so nothing there asks any more.
    yield* orElse(shown, "refused", Effect.void);

    yield* store.settled(channelId, approvalId);
  });

  const answered = Effect.fnUntraced(function* (
    link: LinkedChat,
    { turnId, threadId, postId }: ChannelStore.Owed["turns"][number],
  ) {
    const { messages, turns } = yield* Effect.orDie(threads.conversation(threadId));

    const turn = yield* Effect.orDie(
      Effect.fromOption(Array.findFirst(turns, ({ id }) => id === turnId)),
    );

    const markdown = answerOf(turn, messages, words);

    yield* say(
      link,
      turnId,
      // Once the chat is in another thread, the answer says what it is to.
      link.threadId === threadId ? { markdown } : { markdown, replyTo: postId },
      `The answer can't be shown here. Read it in ${words.app}.`,
    ).pipe(Effect.andThen(store.settled(channelId, turnId)), Effect.uninterruptible);
  });

  /** Asks for an approval: with its buttons only when all it would do is there to read. */
  const asked = Effect.fnUntraced(function* (link: LinkedChat, approvalId: ApprovalId) {
    const approval = yield* Effect.orDie(approvals.get(approvalId));
    const { title, whole, approve, decline } = yield* words.approval(approval);

    const elsewhere = paragraphs(
      title,
      `It can't all be shown here. Read it and decide in ${words.app}.`,
    );

    yield* say(
      link,
      approvalId,
      whole.length > most
        ? { markdown: elsewhere }
        : { markdown: whole, decides: { approvalId, approve, decline } },
      elsewhere,
    ).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => store.settled(channelId, approvalId),
          onSome: (postId) => store.shown(channelId, approvalId, postId),
        }),
      ),
      Effect.uninterruptible,
    );
  });

  /**
   * The next thing to tell that isn't one of `passed`: a decision, then an answer, then an approval. Those `unsure`
   * last time come after the rest, so they hold up nothing.
   */
  const nextFor = (
    link: LinkedChat,
    owed: ChannelStore.Owed,
    passed: ReadonlySet<Topic>,
    unsure: ReadonlySet<Topic>,
  ) => {
    const left = Array.filter(
      [
        ...Array.map(owed.decided, (one) => ({ topic: one.approvalId, tell: decided(link, one) })),
        ...Array.map(owed.turns, (one) => ({ topic: one.turnId, tell: answered(link, one) })),
        ...Array.map(owed.pending, (id) => ({ topic: id, tell: asked(link, id) })),
      ],
      ({ topic }) => !passed.has(topic),
    );

    return Option.orElse(
      Array.findFirst(left, ({ topic }) => !unsure.has(topic)),
      () => Array.head(left),
    );
  };

  /**
   * Tells the chat one thing after another, each looked up when its turn comes: what you do meanwhile changes who is
   * told, and what. One that breaks goodbots stays owed, and costs no other. So does one that may not have arrived,
   * but after a second of those the service itself is down. Gives what is left to try again, if anything is.
   */
  const all = Effect.fnUntraced(function* (before: ReadonlySet<Topic>) {
    const passed = new Set<Topic>();
    const unsure = new Set<Topic>();

    while (true) {
      const link = yield* store.get(channelId);

      if (Option.isNone(link)) {
        return Option.none<Untold>();
      }

      const owed = yield* store.owed(channelId);
      const untold = Option.some<Untold>({ unsure, known: new Set(topicsOf(owed)) });
      const next = nextFor(link.value, owed, passed, before);

      if (Option.isNone(next)) {
        return unsure.size > 0 ? untold : Option.none<Untold>();
      }

      const { topic, tell } = next.value;

      const isDown = yield* tell.pipe(
        Effect.as(false),
        Effect.catchTag("NotPosted", ({ why }) =>
          Effect.sync(() => {
            if (why === "unsure") {
              unsure.add(topic);
              passed.add(topic);
            }

            return why !== "unsure" || unsure.size === 2;
          }),
        ),
        Effect.catchDefect((defect) => {
          passed.add(topic);

          return Effect.as(
            Effect.logError(`goodbots couldn't tell ${channelId} about ${topic}`, defect),
            false,
          );
        }),
      );

      if (isDown) {
        return untold;
      }
    }
  });

  const heardNow = SubscriptionRef.changes(heard);
  const changed = Stream.changes(Stream.map(threads.follow, ({ revisions }) => revisions));

  /** Whatever may leave the chat owed something, now and after each change. */
  const news = Stream.merge(changed, log.follow);

  /** Waits until the chat is owed something that isn't one of `known`. */
  const owedMore = (known: ReadonlySet<Topic>) =>
    news.pipe(
      Stream.mapEffect(() => store.owed(channelId)),
      Stream.filter((owed) => Array.some(topicsOf(owed), (topic) => !known.has(topic))),
      Stream.runHead,
    );

  const untilTold = (wait: Duration.Duration, before: ReadonlySet<Topic>): Effect.Effect<void> =>
    Effect.gen(function* () {
      const count = yield* SubscriptionRef.get(heard);
      const untold = yield* all(before);

      if (Option.isNone(untold)) {
        return;
      }

      const { unsure, known } = untold.value;

      yield* Effect.raceAllFirst([
        Effect.sleep(wait),
        Stream.runHead(Stream.filter(heardNow, (now) => now !== count)),
        owedMore(known),
      ]);
      yield* untilTold(Duration.min(Duration.times(wait, 2), pause.last), unsure);
    });

  const telling = Stream.merge(news, heardNow).pipe(
    // Whatever changes while it speaks is one more look after.
    Stream.buffer({ capacity: 1, strategy: "sliding" }),
    Stream.runForEach(() => untilTold(pause.first, new Set())),
  );

  /** The chat to show an agent writing in, while one works in its thread. */
  const writingIn = Stream.changes(Stream.map(threads.follow, ({ working }) => working)).pipe(
    // What you write enters its thread after its turn started.
    Stream.zipLatest(heardNow),
    Stream.mapEffect(([working]) =>
      Effect.map(
        store.get(channelId),
        Option.filter(({ threadId }) => threadId !== undefined && working.has(threadId)),
      ),
    ),
    Stream.map(Option.map(({ chatId }) => chatId)),
    Stream.changes,
  );

  const writing = writingIn.pipe(
    Stream.switchMap(
      Option.match({
        onNone: () => Stream.empty,
        onSome: (chatId) =>
          Stream.mapEffect(Stream.tick(writingLasts), () => messenger.showWriting(chatId)),
      }),
    ),
    Stream.runDrain,
  );

  return Effect.andThen(
    Effect.all([telling, writing], { concurrency: "unbounded", discard: true }),
    Effect.never,
  );
};

export * as Outbox from "./outbox.ts";
