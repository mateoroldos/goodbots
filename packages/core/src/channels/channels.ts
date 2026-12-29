import type { Actor } from "@goodbots/domain/activity";
import { ActivityId, Actor as Actors } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { ApprovalId, Decision } from "@goodbots/domain/approval";
import type { ChannelId, PostId } from "@goodbots/domain/channel";
import { LinkedChat, Received } from "@goodbots/domain/channel";
import { MessageId } from "@goodbots/domain/message";
import type { ThreadId } from "@goodbots/domain/thread";
import { unfinishedStatuses } from "@goodbots/domain/turn";
import {
  Array,
  Clock,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Ref,
  Semaphore,
  Struct,
  SubscriptionRef,
} from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { Agents } from "../agents/agents.ts";
import { Approvals } from "../approvals/approvals.ts";
import { Threads } from "../threads/threads.ts";
import { ChannelStore } from "./channel-store.ts";
import { ChannelWords } from "./channel-words.ts";
import type { Messenger } from "./messenger.ts";
import { Outbox } from "./outbox.ts";

/** How long a link you open on your phone is good. */
const codeLasts = Duration.toMillis("10 minutes");

/** How long goodbots waits after a bug before it tells a channel anything again. */
const afterBug = "10 seconds";

/** A message as it came, from anyone. */
export interface Arrived {
  readonly channelId: ChannelId;
  /** The service's id for this delivery, the same when it sends the message again. */
  readonly key: string;
  readonly postId: PostId;
  /** The username of the bot it was sent to. */
  readonly bot: string;
  readonly chatId: string;
  /** Whether the chat has nobody but its writer and the bot. */
  readonly isPrivate: boolean;
  readonly userId: string;
  /** What they are called there. */
  readonly name: string;
  readonly text: string;
  /** Whether it holds what isn't text, such as a photo, a voice message or a place. */
  readonly hasFile: boolean;
  /** Whether someone else wrote it, and it was only passed on. */
  readonly isForwarded: boolean;
}

/** A button pressed under an approval, by anyone. */
export interface Pressed {
  readonly channelId: ChannelId;
  readonly userId: string;
  readonly postId: PostId;
  readonly approvalId: ApprovalId;
  readonly decision: Decision;
}

/** The code that links the chat that sends it, until `until`, in milliseconds. */
export interface Code {
  readonly code: string;
  readonly until: number;
}

/** The chats you talk to your agents in. Each channel has one, and hears nobody else. */
export interface Interface {
  readonly link: (channelId: ChannelId) => Effect.Effect<Option.Option<LinkedChat>>;
  /** A code for a link to open on your phone, with at least half its time left. */
  readonly code: Effect.Effect<Code>;
  readonly unlink: (channelId: ChannelId, actor: Actor) => Effect.Effect<void>;
  /** Has what you write in the channel next start a thread with `agentId`. */
  readonly talkTo: (channelId: ChannelId, agentId: AgentId) => Effect.Effect<void>;
  /** The agent a new thread in the channel is with. None while no file has one. */
  readonly agent: (channelId: ChannelId) => Effect.Effect<Option.Option<AgentId>>;
  /**
   * Hears a message, and gives what to answer at once, in Markdown. Heard again under the same key, it finishes what
   * was begun: the message runs once.
   */
  readonly hear: (arrived: Arrived) => Effect.Effect<Option.Option<string>>;
  /** Decides an approval. What the message shows then follows from `tell`. */
  readonly press: (pressed: Pressed) => Effect.Effect<void>;
  /**
   * Tells the channel's chat, for as long as it runs, what your messages there came to and what waits on you, through
   * the `messenger` of `bot`, by its username. What it couldn't say is still owed when it runs again. A chat linked
   * with another bot is unlinked first: this one can't write there until you start it.
   */
  readonly tell: (
    channelId: ChannelId,
    bot: string,
    messenger: Messenger.Interface,
  ) => Effect.Effect<never>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Channels") {}

/** `/new book a flight` as its name and the rest. A service adds the bot's own name to some: `/new@my_bot`. */
const commandOf = (text: string) => {
  const [, name, rest = ""] = /^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text) ?? [];

  return { name: name?.toLowerCase(), rest: rest.trim() };
};

const commands = "/new starts another thread. /stop stops what the agent is doing.";

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ChannelStore.Service;
    const threads = yield* Threads.Service;
    const approvals = yield* Approvals.Service;
    const agents = yield* Agents.Service;
    const words = yield* ChannelWords.Service;
    const log = yield* ActivityLog.Service;
    const random = yield* SecureRandom;

    const codes = yield* Ref.make<ReadonlyArray<Code>>([]);

    // You write one message after another, so each finds the thread the one before it left the chat in.
    const inOrder = Semaphore.withPermit(yield* Semaphore.make(1));

    /** Counts what you did in a chat, so what is owed there is tried at once. */
    const heard = yield* SubscriptionRef.make(0);

    const noted = SubscriptionRef.update(heard, (count) => count + 1);

    const by = (actor: Actor) =>
      Effect.map(random.uuidV7(), (uuid) => ({ activityId: ActivityId.fromUuid(uuid), actor }));

    const good = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;

      return Array.filter(yield* Ref.get(codes), ({ until }) => until > now);
    });

    const code = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const kept = yield* good;
      const last = Array.last(kept);

      if (Option.isSome(last) && last.value.until - now >= codeLasts / 2) {
        return last.value;
      }

      const bytes = yield* random.randomBytes(24);
      const next = { code: Buffer.from(bytes).toString("base64url"), until: now + codeLasts };

      // The one before it stays good: it may be on a screen you are about to point your phone at.
      yield* Ref.set(codes, [...kept, next]);

      return next;
    }).pipe(inOrder, Effect.withSpan("Channels.code"));

    /**
     * The first with a file of: the agent you chose, the one of the chat's thread, those you talked to anywhere, latest
     * first, and all there are.
     */
    const agentFor = Effect.fnUntraced(function* (link: Option.Option<LinkedChat>) {
      const all = Array.map(yield* agents.list, ({ id }) => id);
      const started = yield* threads.list;

      const current = Array.filter(started, ({ id }) =>
        Option.exists(link, ({ threadId }) => threadId === id),
      );

      const chosen = Option.flatMapNullishOr(link, ({ agentId }) => agentId);

      return Array.findFirst(
        [
          ...Option.toArray(chosen),
          ...Array.map([...current, ...started], ({ agentId }) => agentId),
          ...all,
        ],
        (id) => Array.contains(all, id),
      );
    });

    const nameOf = (agentId: AgentId) =>
      Effect.map(agents.list, (all) =>
        Option.match(
          Array.findFirst(all, ({ id }) => id === agentId),
          { onNone: () => agentId, onSome: ({ name }) => name },
        ),
      );

    const noAgent = `No agent works for you yet. Create one in ${words.app}, then write here.`;

    const hello = (agentId: AgentId) =>
      Effect.map(
        nameOf(agentId),
        (name) =>
          `This chat is linked to goodbots. Write here to talk to ${name}, and approve what needs you.\n\n${commands}`,
      );

    /** Links the chat that opened a good link. */
    const linked = Effect.fnUntraced(function* (arrived: Arrived) {
      const link = LinkedChat.make({
        channelId: arrived.channelId,
        userId: arrived.userId,
        chatId: arrived.chatId,
        bot: arrived.bot,
        name: arrived.name.trim() === "" ? arrived.userId : arrived.name.trim(),
        createdAt: yield* DateTime.now,
      });

      yield* store.add(link, yield* by(Actors.cases.You.make({})));
      // Once: no link made before this one works again.
      yield* Ref.set(codes, []);

      const agentId = yield* agentFor(Option.some(link));

      return Option.isNone(agentId) ? noAgent : yield* hello(agentId.value);
    }, Effect.ensuring(noted));

    /** Whether the message is in a turn that waits on you. */
    const isWaiting = Effect.fnUntraced(function* (threadId: ThreadId, messageId: MessageId) {
      const { messages, turns } = yield* Effect.orDie(threads.conversation(threadId));

      return Array.some(
        messages,
        (message) =>
          message.id === messageId &&
          Array.some(turns, ({ id, status }) => id === message.turnId && status === "waiting"),
      );
    });

    /** Puts `text` in the thread the message is for, or starts one with it. Done again, it changes nothing. */
    const put = Effect.fnUntraced(function* (
      { threadId, agentId, messageId }: Received,
      text: string,
    ) {
      if (threadId === undefined) {
        const thread = yield* threads.startWith({ agentId, messageId, text });

        return thread.id;
      }

      yield* threads.post(threadId, messageId, text);

      return threadId;
    });

    /** Hears what you wrote to the agent: in `threadId`, or in a new thread with `agentId`. */
    const post = Effect.fnUntraced(function* (
      { channelId, key, postId }: Arrived,
      to: Pick<Received, "agentId" | "threadId">,
      text: string,
    ) {
      const received = yield* store.receive(
        Received.make({
          channelId,
          key,
          postId,
          messageId: MessageId.fromUuid(yield* random.uuidV7()),
          ...to,
        }),
      );

      return yield* put(received, text).pipe(
        Effect.tap((threadId) => store.enter(channelId, threadId)),
        Effect.flatMap((threadId) => isWaiting(threadId, received.messageId)),
        Effect.map((isWaiting) =>
          isWaiting
            ? Option.some("The agent reads this once you decide on what it asked you.")
            : Option.none<string>(),
        ),
        Effect.catchTag("AgentNotFound", ({ agentId }) =>
          Effect.succeedSome(
            `The agent of this thread, ${agentId}, has no file goodbots can read. Write /new to go on with another.`,
          ),
        ),
        // The id is goodbots' own, and it keeps every thread and project.
        Effect.catchTags({
          MessageIdTaken: Effect.die,
          FileNotFound: Effect.die,
          ThreadNotFound: Effect.die,
          ProjectNotFound: Effect.die,
        }),
      );
    });

    const stop = Effect.fnUntraced(function* ({ threadId }: LinkedChat) {
      const turns =
        threadId === undefined ? [] : (yield* Effect.orDie(threads.conversation(threadId))).turns;

      if (
        threadId === undefined ||
        !Array.some(turns, ({ status }) => Array.contains(unfinishedStatuses, status))
      ) {
        return Option.some("Nothing runs in this thread.");
      }

      yield* Effect.orDie(threads.stop(threadId));

      // What was written until then is owed, and says that it was stopped.
      return Option.none<string>();
    });

    /** Hears a message of yours, in the chat you linked. */
    const heed = Effect.fnUntraced(
      function* (link: LinkedChat, arrived: Arrived) {
        const { channelId } = arrived;
        const text = arrived.text.trim();
        const { name, rest } = commandOf(text);

        if (arrived.hasFile) {
          return Option.some(
            "goodbots reads only text here, so the agent didn't get this. Write it as text.",
          );
        }

        // What you write is trusted as yours: an agent may open every address in it.
        if (arrived.isForwarded) {
          return Option.some(
            "The agent didn't get this: goodbots takes only what you write yourself. To have the agent read it, copy it and paste it here.",
          );
        }

        if (name === "stop") {
          return yield* stop(link);
        }

        const agentId = yield* agentFor(Option.some(link));

        if (Option.isNone(agentId)) {
          return Option.some(noAgent);
        }

        if (name === "start" || name === "help") {
          return Option.some(yield* hello(agentId.value));
        }

        if (name === "new") {
          // Chosen from now on, so the thread is with the agent the answer names.
          yield* store.leave(channelId, agentId.value);

          return rest === ""
            ? Option.some(
                `What you write next starts a thread with ${yield* nameOf(agentId.value)}.`,
              )
            : yield* post(arrived, { agentId: agentId.value }, rest);
        }

        const to = { agentId: agentId.value, ...Struct.pick(link, ["threadId"]) };

        return text === "" ? Option.none() : yield* post(arrived, to, text);
      },
      Effect.catchDefect((defect) =>
        Effect.as(
          Effect.logError("A message in a channel broke goodbots", defect),
          Option.some(
            "Something broke in goodbots, so the agent may not have got this. Look at the thread in goodbots, and send it again if it isn't there.",
          ),
        ),
      ),
      Effect.ensuring(noted),
    );

    const hear = Effect.fn("Channels.hear")(function* (arrived: Arrived) {
      // Anyone else there could read what an agent writes.
      if (!arrived.isPrivate) {
        return Option.none();
      }

      const link = yield* store.get(arrived.channelId);
      const { name, rest } = commandOf(arrived.text.trim());

      if (name === "start" && Array.some(yield* good, ({ code }) => code === rest)) {
        return Option.some(yield* linked(arrived));
      }

      if (Option.isNone(link)) {
        // You found the bot without its link, or the link is too old: nothing here is anyone's yet.
        return name === "start"
          ? Option.some("This bot isn't linked to you. Open the link on the Channels page.")
          : Option.none();
      }

      return link.value.userId === arrived.userId && link.value.chatId === arrived.chatId
        ? yield* heed(link.value, arrived)
        : Option.none();
    }, inOrder);

    const press = Effect.fn("Channels.press")(function* ({
      channelId,
      userId,
      postId,
      approvalId,
      decision,
    }: Pressed) {
      const link = yield* store.get(channelId);

      if (!Option.exists(link, (link) => link.userId === userId)) {
        return;
      }

      // The message you pressed shows the decision, also one from before you linked the chat again, or the first of two
      // that ask the same.
      yield* store.telling(channelId, approvalId);
      yield* store.shown(channelId, approvalId, postId);

      yield* approvals.decide(approvalId, decision, Actors.cases.You.make({})).pipe(
        // You decided it before, elsewhere: the message then says how.
        Effect.catchTag(["ApprovalConflict", "ApprovalNotFound"], () => Effect.void),
      );
    }, Effect.ensuring(noted));

    const unlink = Effect.fn("Channels.unlink")(function* (channelId: ChannelId, actor: Actor) {
      yield* store.remove(channelId, yield* DateTime.now, yield* by(actor));
    }, inOrder);

    const isWithAnother = (channelId: ChannelId, bot: string) =>
      Effect.map(
        store.get(channelId),
        Option.exists((link) => link.bot !== bot),
      );

    const tell: Interface["tell"] = (channelId, bot, messenger) =>
      Effect.when(unlink(channelId, Actors.cases.You.make({})), isWithAnother(channelId, bot)).pipe(
        Effect.andThen(
          Outbox.run(channelId, messenger, { store, threads, approvals, words, log, heard }),
        ),
        Effect.catchDefect((defect) =>
          Effect.logError(`goodbots stopped telling ${channelId}, and starts again`, defect).pipe(
            Effect.andThen(Effect.sleep(afterBug)),
            Effect.andThen(Effect.suspend(() => tell(channelId, bot, messenger))),
          ),
        ),
      );

    return Service.of({
      link: store.get,
      code,
      unlink,
      talkTo: Effect.fn("Channels.talkTo")(store.leave, inOrder),
      agent: Effect.fn("Channels.agent")(function* (channelId) {
        return yield* agentFor(yield* store.get(channelId));
      }),
      hear,
      press,
      tell,
    });
  }),
);

export * as Channels from "./channels.ts";
