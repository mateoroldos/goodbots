import type { Actor } from "@goodbots/domain/activity";
import { ActivityId, Actor as Actors } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { ApprovalId, Decision } from "@goodbots/domain/approval";
import type { ChannelId, PostId } from "@goodbots/domain/channel";
import { LinkedChat, Received } from "@goodbots/domain/channel";
import type { FileId } from "@goodbots/domain/file";
import { MessageId } from "@goodbots/domain/message";
import type { ThreadId } from "@goodbots/domain/thread";
import { unfinishedStatuses } from "@goodbots/domain/turn";
import {
  Array,
  Clock,
  Context,
  DateTime,
  Deferred,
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
import { Files } from "../files/files.ts";
import { Threads } from "../threads/threads.ts";
import { ChannelStore } from "./channel-store.ts";
import { ChannelWords } from "./channel-words.ts";
import type { Messenger } from "./messenger.ts";
import { Outbox } from "./outbox.ts";

/** How long a link you open on your phone is good. */
const codeLasts = Duration.toMillis("10 minutes");

/** How long goodbots waits after a bug before it tells a channel anything again. */
const afterBug = "10 seconds";

/** A file in a message, still at the service: nobody's but yours is fetched. */
export interface Attached {
  readonly name: string;
  /** Whether it was recorded in the chat, to be heard as a message. */
  readonly isVoiceNote: boolean;
  /** `big`: larger than goodbots takes. `lost`: the service didn't hand it over. */
  readonly bytes: Effect.Effect<Uint8Array, "big" | "lost">;
}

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
  readonly files: ReadonlyArray<Attached>;
  /** Whether it holds what goodbots takes nothing of, such as a video or a place. */
  readonly hasOther: boolean;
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

/** What your message says to the agent: words, files or both. */
interface Said {
  readonly text: string;
  readonly files: ReadonlyArray<FileId>;
}

/** Ends the work on a message with what to answer it, as no agent gets it. */
const answer = (markdown: string) => Effect.fail(Option.some(markdown));

/** What ends a message still on its way: a `/stop`, and another link or none. */
type Ending = Deferred.Deferred<void>;

const noFiles = { ids: [], spoken: [], refused: [] };

/** What you wrote yourself: words that came with a file someone else sent aren't yours, nor a command of yours. */
const yoursIn = ({ text, isForwarded }: Arrived) => (isForwarded ? "" : text.trim());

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
    const files = yield* Files.Service;
    const approvals = yield* Approvals.Service;
    const agents = yield* Agents.Service;
    const words = yield* ChannelWords.Service;
    const log = yield* ActivityLog.Service;
    const random = yield* SecureRandom;

    const codes = yield* Ref.make<ReadonlyArray<Code>>([]);

    // You write one message after another, so each finds the thread the one before it left the chat in, also when that
    // one's files take long to come.
    const inTurn = Semaphore.withPermit(yield* Semaphore.make(1));

    /** One change to a chat at a time. Never held while a file comes, so a `/stop` or an unlink is never behind one. */
    const inOrder = Semaphore.withPermit(yield* Semaphore.make(1));

    /** The messages on their way to an agent. Each ends early once its deferred is done. */
    const underway = new Set<Ending>();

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

    /** The link of the chat that `arrived` came from, when it is yours. */
    const mine = ({ channelId, userId, chatId }: Arrived) =>
      Effect.map(
        store.get(channelId),
        Option.filter((link) => link.userId === userId && link.chatId === chatId),
      );

    /** Ends those of `endings` whose message is still on its way, and says whether any was. */
    const end = Effect.fnUntraced(function* (endings: Iterable<Ending>) {
      const left = Array.filter(endings, (ending) => underway.has(ending));

      yield* Effect.forEach(left, (ending) => Deferred.succeed(ending, undefined));

      return Array.isReadonlyArrayNonEmpty(left);
    });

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

    /** Puts what you said in the thread the message is for, or starts one with it. */
    const put = Effect.fnUntraced(
      function* ({ threadId, agentId, messageId }: Received, { text, files }: Said) {
        yield* threadId === undefined
          ? threads.startWith({ agentId, messageId, text, files })
          : threads.post(threadId, messageId, text, files);
      },
      Effect.catchTag("AgentNotFound", ({ agentId }) =>
        answer(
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

    /** Fetches and keeps the files of a message of yours, and says why it couldn't keep some. */
    const keep = Effect.fnUntraced(function* (
      { files: attached, isForwarded }: Arrived,
      agentId: AgentId,
    ) {
      // One at a time, as each is whole in memory.
      const kept = yield* Effect.forEach(attached, ({ name, bytes, isVoiceNote }) =>
        bytes.pipe(
          Effect.flatMap((all) =>
            // One you pass on is someone else speaking.
            (isVoiceNote && !isForwarded
              ? files.addVoiceNote(all, agentId)
              : Effect.map(files.add(name, all, agentId), (file) => ({ file, text: "" }))
            ).pipe(Effect.mapError(({ why }) => why)),
          ),
          Effect.mapError((why) => words.notAdded(name, why)),
          Effect.result,
        ),
      );

      const added = Array.getSuccesses(kept);

      return {
        ids: Array.map(added, ({ file }) => file.id),
        spoken: Array.map(added, ({ text }) => text),
        refused: Array.getFailures(kept),
      };
    });

    const stop = Effect.fnUntraced(function* (
      { threadId }: LinkedChat,
      before: ReadonlyArray<Ending>,
    ) {
      const wasUnderway = yield* end(before);

      const turns =
        threadId === undefined ? [] : (yield* Effect.orDie(threads.conversation(threadId))).turns;

      if (
        threadId === undefined ||
        !Array.some(turns, ({ status }) => Array.contains(unfinishedStatuses, status))
      ) {
        // One that was on its way says so itself.
        return wasUnderway ? Option.none() : Option.some("Nothing runs in this thread.");
      }

      yield* Effect.orDie(threads.stop(threadId));

      // What was written until then is owed, and says that it was stopped.
      return Option.none<string>();
    });

    /** Changes your chat by what you wrote in it, one change at a time. None when the chat isn't yours. */
    const inYours = <A, E>(arrived: Arrived, change: (link: LinkedChat) => Effect.Effect<A, E>) =>
      inOrder(
        Effect.flatMap(
          mine(arrived),
          Option.match({
            onNone: () => Effect.succeedNone,
            onSome: (link) => change(link).pipe(Effect.asSome, Effect.ensuring(noted)),
          }),
        ),
      );

    /**
     * Notes which thread a message of yours is for, and gives what is written in it. Fails with the answer, if any, to
     * one that is for no agent.
     */
    const take = Effect.fnUntraced(function* (link: LinkedChat, arrived: Arrived) {
      const { channelId, key, postId, isForwarded, hasOther } = arrived;
      const text = yoursIn(arrived);
      const { name, rest } = commandOf(text);
      const hasFiles = Array.isReadonlyArrayNonEmpty(arrived.files);

      if (hasOther && !hasFiles) {
        return yield* answer(
          "The agent didn't get this: goodbots takes words, voice notes, pictures, PDFs, recordings and text files here.",
        );
      }

      // What you write is trusted as yours: an agent may open every address in it.
      if (isForwarded && !hasFiles) {
        return yield* answer(
          "The agent didn't get this: goodbots takes only words you write yourself. To have the agent read it, copy it and paste it here.",
        );
      }

      const agentId = yield* agentFor(Option.some(link));

      if (Option.isNone(agentId)) {
        return yield* answer(noAgent);
      }

      if (name === "start" || name === "help") {
        return yield* answer(yield* hello(agentId.value));
      }

      const isNew = name === "new";
      const written = isNew ? rest : text;

      if (isNew) {
        // Chosen from now on, so the thread is with the agent the answer names.
        yield* store.leave(channelId, agentId.value);
      }

      if (written === "" && !hasFiles) {
        return yield* isNew
          ? answer(`What you write next starts a thread with ${yield* nameOf(agentId.value)}.`)
          : Effect.fail(Option.none());
      }

      const to = { agentId: agentId.value };

      const received = yield* store.receive(
        Received.make({
          channelId,
          key,
          postId,
          messageId: MessageId.fromUuid(yield* random.uuidV7()),
          ...(isNew ? to : { ...to, ...Struct.pick(link, ["threadId"]) }),
        }),
      );

      return { received, written };
    });

    /** Whether the message is in its thread already: the service sent it again. */
    const isStored = (threadId: ThreadId, messageId: MessageId) =>
      threads.history(threadId).pipe(
        Effect.map(Array.some(({ id }) => id === messageId)),
        Effect.catchTag("ThreadNotFound", () => Effect.succeed(false)),
      );

    /** Takes a message of yours to its agent, unless `ending` comes first, and gives what to answer. */
    const pass = Effect.fnUntraced(
      function* (arrived: Arrived, ending: Ending) {
        const taken = yield* inYours(arrived, (link) => take(link, arrived));

        if (Option.isNone(taken)) {
          return Option.none();
        }

        const { received, written } = taken.value;
        const { channelId, messageId, agentId } = received;
        const threadId = received.threadId ?? Threads.startedBy(messageId);
        // Its files are fetched, and paid for, once.
        const isThere = yield* isStored(threadId, messageId);

        const { ids, spoken, refused } = yield* Effect.raceFirst(
          // First, so a message that waited until its end fetches nothing.
          Effect.as(Deferred.await(ending), noFiles),
          isThere ? Effect.succeed(noFiles) : keep(arrived, agentId),
        );

        const notes = yield* inYours(
          arrived,
          Effect.fnUntraced(function* (link) {
            if (!isThere) {
              yield* Effect.when(
                answer("Stopped. The agent didn't get your message, which was still on its way."),
                Deferred.isDone(ending),
              );

              if (arrived.files.length > 0 && ids.length === 0) {
                return yield* answer(
                  Array.join([...refused, "The agent didn't get your message."], "\n\n"),
                );
              }

              const text = Array.filter([written, ...spoken], (part) => part !== "");

              yield* put(received, { text: Array.join(text, "\n\n"), files: ids });
            }

            // You may have chosen another agent while its files came: what you write next is for that one.
            if (
              link.threadId === received.threadId &&
              (link.agentId === undefined || link.agentId === agentId)
            ) {
              yield* store.enter(channelId, threadId);
            }

            return Array.join(
              [
                ...refused,
                ...(arrived.hasOther
                  ? ["The agent didn't get the rest: goodbots can't read it."]
                  : []),
                ...(arrived.isForwarded && arrived.text.trim() !== ""
                  ? [
                      "The agent got the file, not the words that came with it: goodbots takes only words you write yourself.",
                    ]
                  : []),
                ...((yield* isWaiting(threadId, messageId))
                  ? ["The agent reads this once you decide on what it asked you."]
                  : []),
              ],
              "\n\n",
            );
          }),
        );

        return Option.filter(notes, (all) => all !== "");
      },
      Effect.catch(Effect.succeed<Option.Option<string>>),
    );

    /** Links the chat, if the message opens a good link. */
    const opened = Effect.fnUntraced(function* (
      arrived: Arrived,
      code: string,
      before: ReadonlyArray<Ending>,
    ) {
      if (Array.some(yield* good, (one) => one.code === code)) {
        yield* end(before);

        return Option.some(yield* linked(arrived));
      }

      // You found the bot without its link, or the link is too old: nothing here is anyone's yet.
      return Option.isNone(yield* store.get(arrived.channelId))
        ? Option.some("This bot isn't linked to you. Open the link on the Channels page.")
        : Option.none();
    });

    const hear = Effect.fn("Channels.hear")(
      function* (arrived: Arrived) {
        // Anyone else there could read what an agent writes.
        if (!arrived.isPrivate) {
          return Option.none();
        }

        // Read as it comes, so a `/stop` ends nothing you write after it.
        const before = [...underway];
        const { name, rest } = commandOf(yoursIn(arrived));

        if (name === "start") {
          const answer = yield* inOrder(opened(arrived, rest, before));

          if (Option.isSome(answer)) {
            return answer;
          }
        }

        if (name === "stop") {
          return Option.flatten(yield* inYours(arrived, (link) => stop(link, before)));
        }

        return yield* Effect.acquireUseRelease(
          Effect.sync(() => {
            const ending: Ending = Deferred.makeUnsafe();

            underway.add(ending);

            return ending;
          }),
          (ending) => inTurn(pass(arrived, ending)),
          (ending) => Effect.sync(() => underway.delete(ending)),
        );
      },
      (hearing, arrived) =>
        Effect.catchDefect(hearing, (defect) =>
          Effect.logError("A message in a channel broke goodbots", defect).pipe(
            Effect.andThen(mine(arrived)),
            Effect.map(
              Option.as(
                "Something broke in goodbots, so the agent may not have got this. Look at the thread in goodbots, and send it again if it isn't there.",
              ),
            ),
          ),
        ),
    );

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
      yield* end(underway);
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
