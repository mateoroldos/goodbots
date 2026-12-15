import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { AgentNotFound, ModelNotFound } from "@goodbots/domain/agent";
import type { Exchange } from "@goodbots/domain/message";
import { Author, Message, MessageId, textOf } from "@goodbots/domain/message";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type { StartThread, ThreadNotFound } from "@goodbots/domain/thread";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, Trigger, Turn, TurnId, next } from "@goodbots/domain/turn";
import {
  Array,
  Cause,
  Context,
  DateTime,
  Effect,
  ExecutionPlan,
  Exit,
  Fiber,
  FiberMap,
  Layer,
  Option,
  PubSub,
  RcMap,
  Schema,
  Semaphore,
  Stream,
  String,
  SubscriptionRef,
} from "effect";
import { AiError, LanguageModel, Prompt } from "effect/ai";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { Agents } from "../agents/agents.ts";
import { Models } from "../models/models.ts";
import { ThreadStore } from "./thread-store.ts";

export class TurnFailed extends Schema.TaggedError<TurnFailed, { readonly brand: unique symbol }>()(
  "Threads.TurnFailed",
  { threadId: ThreadId, reason: AiError.AiErrorReason },
) {}

/** The agent answered with no text, which a message can't hold. */
export class EmptyReply extends Schema.TaggedError<EmptyReply, { readonly brand: unique symbol }>()(
  "Threads.EmptyReply",
  { threadId: ThreadId },
) {}

/** The turn ended before it answered: you stopped it, or goodbots is stopping. */
export class TurnStopped extends Schema.TaggedError<
  TurnStopped,
  { readonly brand: unique symbol }
>()("Threads.TurnStopped", { threadId: ThreadId }) {}

/** A thread as stored: its messages and its turns, oldest first. */
export interface Conversation {
  readonly thread: Thread;
  readonly messages: ReadonlyArray<Message>;
  readonly turns: ReadonlyArray<Turn>;
}

/** The reply a running turn has written so far. */
export interface Draft {
  readonly turnId: TurnId;
  readonly text: string;
}

/** Conversations between you and an agent. Each thread runs one turn at a time, whoever sends. */
export interface Interface {
  readonly start: (input: StartThread) => Effect.Effect<Thread, AgentNotFound | ProjectNotFound>;
  /**
   * One turn: stores your message, asks the agent, stores its reply. Your message stays if the turn fails.
   * The turn runs on if the caller stops waiting; it ends interrupted only when goodbots stops.
   */
  readonly send: (
    threadId: ThreadId,
    text: string,
  ) => Effect.Effect<
    Exchange,
    ThreadNotFound | AgentNotFound | ModelNotFound | TurnFailed | EmptyReply | TurnStopped
  >;
  /** Stores your message and queues the turn it starts, then returns: `watch` shows the turn run. */
  readonly post: (
    threadId: ThreadId,
    text: string,
  ) => Effect.Effect<void, ThreadNotFound | AgentNotFound>;
  /** Stops the thread's unfinished turns: the one running, and those queued or waiting. Each ends interrupted. */
  readonly stop: (threadId: ThreadId) => Effect.Effect<void, ThreadNotFound>;
  /** Newest first. */
  readonly list: Effect.Effect<ReadonlyArray<Thread>>;
  /** Oldest first. */
  readonly history: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Message>, ThreadNotFound>;
  /**
   * The thread as stored now, then again after each change to its messages or turns. A slow reader gets the
   * latest conversation, never a stale one; changes that land together may come as one.
   */
  readonly watch: (threadId: ThreadId) => Stream.Stream<Conversation, ThreadNotFound>;
  /**
   * The reply the agent is writing in the thread now, then again after each piece; none between turns. It is held
   * in memory only: the turn stores the finished reply as a message, and a turn that ends early drops it.
   */
  readonly draft: (threadId: ThreadId) => Stream.Stream<Option.Option<Draft>>;
}

/** A failed turn's short reason: the model's error kind, or the error's own tag. */
const failureOf = (cause: Cause.Cause<{ readonly _tag: string }>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => "Defect",
    onSome: (error) => (Schema.is(TurnFailed)(error) ? error.reason._tag : error._tag),
  });

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Threads") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ThreadStore.Service;
    const agents = yield* Agents.Service;
    const models = yield* Models.Service;
    const random = yield* SecureRandom;

    const locks = yield* RcMap.make({
      lookup: (_: ThreadId) => Semaphore.make(1),
      idleTimeToLive: "1 minute",
    });

    /** Turns that are queued or running. Closing the layer's scope interrupts them. */
    const turns = yield* FiberMap.make<
      TurnId,
      Message,
      ThreadNotFound | AgentNotFound | ModelNotFound | TurnFailed | EmptyReply
    >();

    /** The ids of threads whose messages or turns changed, published after each write. */
    const changes = yield* Effect.acquireRelease(PubSub.unbounded<ThreadId>(), PubSub.shutdown);

    /** Each thread's draft, while its turn writes a reply. */
    const drafts = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, Draft>>(new Map());

    const changed = (threadId: ThreadId) => Effect.asVoid(PubSub.publish(changes, threadId));

    const advance = (turnId: TurnId, event: Event) =>
      Effect.tap(store.advance(turnId, event), ({ threadId }) => changed(threadId));

    const message = (threadId: ThreadId, turnId: TurnId, author: Author, text: string) =>
      Effect.gen(function* () {
        return Message.make({
          id: MessageId.fromUuid(yield* random.uuidV7()),
          threadId,
          turnId,
          author,
          parts: [{ type: "text", text }],
          createdAt: yield* DateTime.now,
        });
      });

    const start = Effect.fn("Threads.start")(function* (input: StartThread) {
      yield* agents.get(input.agentId);

      const thread = Thread.make({
        ...input,
        id: ThreadId.fromUuid(yield* random.uuidV7()),
        createdAt: yield* DateTime.now,
      });

      yield* store.add(thread, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor: Actor.cases.You.make({}),
      });

      return thread;
    });

    /** Drops the thread's draft. */
    const forget = (threadId: ThreadId) =>
      SubscriptionRef.update(drafts, (current) => {
        const rest = new Map(current);

        rest.delete(threadId);

        return rest;
      });

    /** Asks the agent to answer the thread as stored, and stores its reply. */
    const answer = Effect.fn("Threads.answer")(function* (
      thread: Thread,
      instructions: string,
      turnId: TurnId,
    ) {
      const history = yield* store.history(thread.id);

      const prompt = Prompt.make([
        { role: "system", content: instructions },
        ...Array.map(history, (entry) =>
          Author.match(entry.author, {
            You: () => ({ role: "user" as const, content: textOf(entry) }),
            Agent: () => ({ role: "assistant" as const, content: textOf(entry) }),
          }),
        ),
      ]);

      const write = (delta: string) =>
        SubscriptionRef.update(drafts, (current) =>
          new Map(current).set(thread.id, {
            turnId,
            text: (current.get(thread.id)?.text ?? "") + delta,
          }),
        );

      const model = yield* LanguageModel.LanguageModel;

      // A model that answers after another failed starts the draft over.
      yield* forget(thread.id);

      const written = yield* model.streamText({ prompt }).pipe(
        Stream.mapError((error) => new TurnFailed({ threadId: thread.id, reason: error.reason })),
        Stream.runForEach((part) => (part.type === "text-delta" ? write(part.delta) : Effect.void)),
        Effect.andThen(SubscriptionRef.get(drafts)),
      );

      const replyText = String.trim(written.get(thread.id)?.text ?? "");

      if (replyText === "") {
        return yield* new EmptyReply({ threadId: thread.id });
      }

      const reply = yield* message(
        thread.id,
        turnId,
        Author.cases.Agent.make({ agentId: thread.agentId }),
        replyText,
      );

      yield* store.append(reply);
      yield* changed(thread.id);

      return reply;
    });

    /** Every turn ends: done, failed with a short reason, or interrupted. */
    const end =
      (turnId: TurnId) =>
      <A, E extends { readonly _tag: string }>(exit: Exit.Exit<A, E>) =>
        advance(
          turnId,
          Exit.match(exit, {
            onSuccess: () => Event.cases.Finish.make({}),
            onFailure: (cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Event.cases.Interrupt.make({})
                : Event.cases.Fail.make({ reason: failureOf(cause) }),
          }),
        ).pipe(Effect.orDie);

    /**
     * Waits for the thread's lock, then answers with the agent as it is then. However it ends, the turn's
     * status says so.
     */
    const run = (threadId: ThreadId, turnId: TurnId) =>
      Effect.gen(function* () {
        const lock = yield* RcMap.get(locks, threadId);

        const running = Effect.gen(function* () {
          yield* advance(turnId, Event.cases.Start.make({})).pipe(Effect.orDie);

          const thread = yield* store.get(threadId);
          const { agent, instructions } = yield* agents.get(thread.agentId);

          // The draft goes once the reply is stored, or the turn ends without one.
          return yield* answer(thread, instructions, turnId).pipe(
            // The next model answers when one fails; a turn fails only when the last one does.
            Effect.withExecutionPlan(
              ExecutionPlan.make(
                ...Array.map(models.chain(Array.ensure(agent.model ?? [])), (provide) => ({
                  provide,
                  while: Schema.is(TurnFailed),
                })),
              ),
            ),
            Effect.ensuring(forget(threadId)),
          );
        });

        return yield* lock.withPermit(running);
      }).pipe(Effect.onExit(end(turnId)), Effect.scoped);

    /** Stores your message and its queued turn, and starts the turn's fiber. */
    const queue = Effect.fn("Threads.queue")(function* (threadId: ThreadId, text: string) {
      const thread = yield* store.get(threadId);

      yield* agents.get(thread.agentId);

      const turnId = TurnId.fromUuid(yield* random.uuidV7());
      const yours = yield* message(threadId, turnId, Author.cases.You.make({}), text);
      const now = yield* DateTime.now;

      const queued = Turn.make({
        id: turnId,
        threadId,
        trigger: Trigger.cases.You.make({}),
        status: "queued",
        createdAt: now,
        updatedAt: now,
      });

      // Uninterruptible, so a stored turn always gets its fiber.
      const turn = yield* Effect.uninterruptible(
        Effect.andThen(
          Effect.andThen(store.queue(queued, yours), changed(threadId)),
          FiberMap.run(turns, turnId, run(threadId, turnId)),
        ),
      );

      return { yours, turn };
    });

    const post = Effect.fn("Threads.post")(function* (threadId: ThreadId, text: string) {
      yield* queue(threadId, text);
    });

    const send = Effect.fn("Threads.send")(function* (threadId: ThreadId, text: string) {
      const { yours, turn } = yield* queue(threadId, text);

      const exit = yield* Fiber.await(turn);

      if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)) {
        return yield* new TurnStopped({ threadId });
      }

      return { yours, reply: yield* exit };
    });

    /**
     * Interrupts a turn's fiber, which records the end. A waiting turn has no fiber, so it is cancelled in the
     * store; one that ended meanwhile keeps its status.
     */
    const cancel = (turnId: TurnId) =>
      Effect.flatMap(FiberMap.has(turns, turnId), (hasFiber) =>
        hasFiber
          ? FiberMap.remove(turns, turnId)
          : advance(turnId, Event.cases.Cancel.make({})).pipe(
              Effect.catchTag("TurnConflict", () => Effect.void),
              Effect.orDie,
            ),
      );

    const stop = Effect.fn("Threads.stop")(function* (threadId: ThreadId) {
      const unfinished = Array.filter(yield* store.turns(threadId), ({ status }) =>
        Option.isSome(next(status, Event.cases.Cancel.make({}))),
      );

      // Newest first, so stopping the running turn never lets a queued one start.
      yield* Effect.forEach(Array.reverse(unfinished), ({ id }) => cancel(id));
    });

    // A turn left running by the last process ends interrupted, never replayed: the model call or a tool may have
    // half happened. Queued turns run, oldest first, each behind its thread's lock.
    const unfinished = yield* store.unfinished;

    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "running"),
      ({ id }) => advance(id, Event.cases.Interrupt.make({})).pipe(Effect.orDie),
    );

    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "queued"),
      (turn) => FiberMap.run(turns, turn.id, run(turn.threadId, turn.id)),
    );

    const read = (threadId: ThreadId) =>
      Effect.all({
        thread: store.get(threadId),
        messages: store.history(threadId),
        turns: store.turns(threadId),
      });

    const watch = (threadId: ThreadId) =>
      Stream.unwrap(
        Effect.gen(function* () {
          // Subscribed before the first read, so a write between the two still signals.
          const subscription = yield* PubSub.subscribe(changes);

          const signals = Stream.fromSubscription(subscription).pipe(
            Stream.filter((id) => id === threadId),
            Stream.buffer({ capacity: 1, strategy: "sliding" }),
          );

          return Stream.concat(Stream.make(threadId), signals).pipe(
            Stream.mapEffect(() => read(threadId)),
          );
        }),
      );

    return Service.of({
      start,
      send,
      post,
      stop,
      list: store.list,
      history: store.history,
      watch,
      draft: (threadId) =>
        SubscriptionRef.changes(drafts).pipe(
          Stream.map((current) => Option.fromNullishOr(current.get(threadId))),
          Stream.changes,
        ),
    });
  }),
);

export * as Threads from "./threads.ts";
