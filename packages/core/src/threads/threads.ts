import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { Agent, AgentNotFound, ModelNotFound } from "@goodbots/domain/agent";
import { Author, Message, MessageId, textOf } from "@goodbots/domain/message";
import type { MessageIdTaken } from "@goodbots/domain/message";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type { StartThread, ThreadNotFound } from "@goodbots/domain/thread";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Requester } from "@goodbots/domain/approval";
import { Event, Trigger, Turn, TurnId, unfinishedStatuses } from "@goodbots/domain/turn";
import type { TurnFailure } from "@goodbots/domain/turn";
import {
  Array,
  Cause,
  Context,
  DateTime,
  Effect,
  ExecutionPlan,
  Exit,
  FiberMap,
  Layer,
  Match,
  Option,
  PubSub,
  RcMap,
  Result,
  Schema,
  Semaphore,
  Stream,
  String,
  SubscriptionRef,
} from "effect";
import type { Types } from "effect";
import type { LanguageModel } from "effect/ai";
import { AiError, Prompt } from "effect/ai";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { Agents } from "../agents/agents.ts";
import { Approvals } from "../approvals/approvals.ts";
import { Models } from "../models/models.ts";
import { Steps } from "../steps/steps.ts";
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
   * Stores your message and queues the turn it starts, then returns your message: `watch` shows the turn run.
   * You name the message, so posting it again stores and runs it once.
   * The turn asks the agent and stores its reply; your message stays if it fails. It ends interrupted only when
   * you stop it or goodbots stops.
   */
  readonly post: (
    threadId: ThreadId,
    messageId: MessageId,
    text: string,
  ) => Effect.Effect<Message, ThreadNotFound | AgentNotFound | MessageIdTaken>;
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

/** What can fail a turn. */
type TurnError = ThreadNotFound | AgentNotFound | ModelNotFound | TurnFailed | EmptyReply;

/** Why the model's provider failed a turn, by the kind of error it gave. */
const providerFailure = (reason: AiError.AiErrorReason): TurnFailure =>
  Match.value(reason._tag).pipe(
    Match.when("AuthenticationError", () => "signedOut" as const),
    Match.whenOr("RateLimitError", "QuotaExhaustedError", () => "limited" as const),
    Match.whenOr("InternalProviderError", "NetworkError", () => "unreachable" as const),
    Match.orElse(() => "refused" as const),
  );

/** How a failed turn ends: why, with the provider's words when it gave some. A thread gone mid-turn is a bug. */
const failureOf = (cause: Cause.Cause<TurnError>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => Event.cases.Fail.make({ reason: "bug" }),
    onSome: Match.valueTags({
      "Threads.TurnFailed": ({ reason }) =>
        Event.cases.Fail.make({ reason: providerFailure(reason), detail: reason.message }),
      "Threads.EmptyReply": () => Event.cases.Fail.make({ reason: "emptyReply" }),
      AgentNotFound: () => Event.cases.Fail.make({ reason: "agentMissing" }),
      ModelNotFound: () => Event.cases.Fail.make({ reason: "modelUnknown" }),
      ThreadNotFound: () => Event.cases.Fail.make({ reason: "bug" }),
    }),
  });

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Threads") {}

/** What a call answers when its turn stopped while it waited on you. */
const stopped = "It did not run: the turn stopped before the user decided on it.";

/**
 * The prompt for a turn's next step: the agent's instructions, then the thread. Each step of the agent's goes
 * back as the model wrote it, its tool results after it.
 */
const promptOf = (instructions: string, history: ReadonlyArray<Message>) =>
  Prompt.make([
    { role: "system", content: instructions },
    ...Array.flatMap(history, (entry) =>
      Author.match(entry.author, {
        You: (): ReadonlyArray<Prompt.MessageEncoded> => [{ role: "user", content: textOf(entry) }],
        Agent: (): ReadonlyArray<Prompt.MessageEncoded> => {
          const answered = Array.filter(entry.parts, (part) => part.type === "tool-result");

          // A call that waited on you in a turn that stopped never ran, and providers want each call answered.
          const results = [
            ...answered,
            ...Array.filterMap(entry.parts, (part) =>
              part.type === "tool-call" && !Array.some(answered, ({ id }) => id === part.id)
                ? Result.succeed({
                    type: "tool-result" as const,
                    id: part.id,
                    name: part.name,
                    isFailure: true,
                    result: stopped,
                  })
                : Result.failVoid,
            ),
          ];

          const step = {
            role: "assistant" as const,
            content: Array.filter(entry.parts, (part) => part.type !== "tool-result"),
          };

          return Array.isReadonlyArrayNonEmpty(results)
            ? [step, { role: "tool" as const, content: results }]
            : [step];
        },
      }),
    ),
  ]);

/**
 * Asked of the model on a turn's last step. Its tools stay offered, as a changed tool set costs the provider's cache;
 * a tool it calls anyway doesn't run: it answers that tools are off, and the turn ends there.
 */
const lastStep =
  "This is the last step this turn allows. Answer now without calling tools: say what you did, and what is left to do.";

/** What a call answers when the agent's rules never allow its tool. */
const refused = "This agent's rules don't allow this tool. It did not run.";

/** What a call answers when its tool didn't run: on the last step, or when the tool gives no result here. */
const unanswered = (last: boolean) =>
  last ? "Tools are disabled on the last step." : "This tool gave no result.";

/** A tool's own failure, which the next model would meet again. */
const toolReasons: ReadonlySet<string> = new Set([
  "ToolNotFoundError",
  "ToolParameterValidationError",
  "InvalidToolResultError",
  "ToolResultEncodingError",
  "ToolConfigurationError",
  "ToolkitRequiredError",
]);

/** Whether the next model should answer: its provider failed, not a tool, which would fail the next model too. */
const providerFailed = (error: TurnFailed | EmptyReply | ThreadNotFound) =>
  Schema.is(TurnFailed)(error) && !toolReasons.has(error.reason._tag);

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ThreadStore.Service;
    const agents = yield* Agents.Service;
    const models = yield* Models.Service;
    const approvals = yield* Approvals.Service;
    const steps = yield* Steps.Service;
    const random = yield* SecureRandom;

    const locks = yield* RcMap.make({
      lookup: (_: ThreadId) => Semaphore.make(1),
      idleTimeToLive: "1 minute",
    });

    /** Turns that are queued or running. Closing the layer's scope interrupts them. */
    const turns = yield* FiberMap.make<TurnId, "done" | "waiting", TurnError>();

    /** The ids of threads whose messages or turns changed, published after each write. */
    const changes = yield* Effect.acquireRelease(PubSub.unbounded<ThreadId>(), PubSub.shutdown);

    /** Each thread's draft, while its turn writes a reply. */
    const drafts = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, Draft>>(new Map());

    const changed = (threadId: ThreadId) => Effect.asVoid(PubSub.publish(changes, threadId));

    const advance = (turnId: TurnId, event: Event) =>
      Effect.tap(store.advance(turnId, event), ({ threadId }) => changed(threadId));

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

    /**
     * A turn's steps: each asks the model once, runs the tools it calls, and stores what it wrote as one message.
     * The turn goes on while the model calls tools, up to the agent's step limit. Answers the last step's message.
     */
    const answer = Effect.fn("Threads.answer")(function* (
      thread: Thread,
      agent: Agent,
      instructions: string,
      turnId: TurnId,
    ) {
      const write = (delta: string) =>
        SubscriptionRef.update(drafts, (current) =>
          new Map(current).set(thread.id, {
            turnId,
            text: (current.get(thread.id)?.text ?? "") + delta,
          }),
        );

      // A model that answers after another failed starts the draft over, and goes on from the steps stored.
      yield* forget(thread.id);

      const earlier = Array.filter(
        yield* store.history(thread.id),
        (message) => message.turnId === turnId && Author.guards.Agent(message.author),
      ).length;

      /** Runs steps from the `n`th: done when one calls no tool, waiting when a call needs your approval. */
      const step = (
        n: number,
      ): Effect.Effect<
        "done" | "waiting",
        ThreadNotFound | TurnFailed | EmptyReply,
        LanguageModel.LanguageModel
      > =>
        Effect.gen(function* () {
          const last = agent.steps !== undefined && n >= agent.steps;
          const history = yield* store.history(thread.id);
          const prompt = promptOf(instructions, history);

          const parts = yield* steps
            .stream(
              thread,
              agent.rules,
              last ? Prompt.concat(prompt, Prompt.make(lastStep)) : prompt,
              last,
            )
            .pipe(
              Stream.mapError(
                (error) => new TurnFailed({ threadId: thread.id, reason: error.reason }),
              ),
              Stream.tap((part) => (part.type === "text-delta" ? write(part.delta) : Effect.void)),
              Stream.runCollect,
            );

          const text = String.trim(
            Array.join(
              Array.filterMap(parts, (part) =>
                part.type === "text-delta" ? Result.succeed(part.delta) : Result.failVoid,
              ),
              "",
            ),
          );

          const calls = Array.filterMap(parts, (part) =>
            part.type === "tool-call" && !part.providerExecuted
              ? Result.succeed({
                  type: "tool-call" as const,
                  id: part.id,
                  name: part.name,
                  params: part.params,
                })
              : Result.failVoid,
          );

          const results = Array.filterMap(parts, (part) =>
            part.type === "tool-result" && !part.providerExecuted && !part.preliminary
              ? Result.succeed({
                  type: "tool-result" as const,
                  id: part.id,
                  name: part.name,
                  isFailure: part.isFailure,
                  result: part.encodedResult,
                })
              : Result.failVoid,
          );

          // Calls the agent's rules held back: refused at once when they never allow the tool, else asked of you.
          const held = Array.filter(calls, ({ id }) =>
            Array.some(
              parts,
              (part) => part.type === "tool-approval-request" && part.toolCallId === id,
            ),
          );

          const never = Array.filter(held, ({ name }) => agent.rules?.[name] === "never");
          const asked = Array.filter(held, ({ name }) => agent.rules?.[name] !== "never");

          // Every call but an asked one has a result, so the next prompt pairs each with its answer.
          const answered = [
            ...results,
            ...Array.filterMap(calls, ({ id, name }) =>
              Array.some(results, (result) => result.id === id) ||
              Array.some(asked, (call) => call.id === id)
                ? Result.failVoid
                : Result.succeed({
                    type: "tool-result" as const,
                    id,
                    name,
                    isFailure: true,
                    result: Array.some(never, (call) => call.id === id)
                      ? refused
                      : unanswered(last),
                  }),
            ),
          ];

          if (text === "" && !Array.isReadonlyArrayNonEmpty(calls)) {
            return yield* new EmptyReply({ threadId: thread.id });
          }

          const usage = Array.findFirst(parts, (part) => part.type === "finish").pipe(
            Option.map(({ usage }) => ({
              inputTokens: usage.inputTokens.total ?? 0,
              outputTokens: usage.outputTokens.total ?? 0,
            })),
          );

          const written = Message.make({
            id: MessageId.fromUuid(yield* random.uuidV7()),
            threadId: thread.id,
            turnId,
            author: Author.cases.Agent.make({ agentId: thread.agentId }),
            parts: [
              ...(text === "" ? [] : [{ type: "text" as const, text }]),
              ...calls,
              ...answered,
            ],
            createdAt: yield* DateTime.now,
          });

          const stored = Option.match(usage, {
            onNone: () => written,
            onSome: (counted) => Message.make({ ...written, usage: counted }),
          });

          yield* store.append(stored);

          yield* Effect.forEach(asked, ({ id, name, params }) => {
            const request: Types.Mutable<Approvals.Request> = {
              requester: Requester.cases.Agent.make({ agentId: thread.agentId, turnId }),
              call: { name, params, callId: id },
            };

            if (thread.projectId !== undefined) {
              request.projectId = thread.projectId;
            }

            // What the model wrote before its calls says why it makes them.
            if (text !== "") {
              request.reason = text;
            }

            return approvals.request(request).pipe(Effect.orDie);
          });

          yield* changed(thread.id);

          if (Array.isReadonlyArrayNonEmpty(asked)) {
            return "waiting";
          }

          if (last || !Array.isReadonlyArrayNonEmpty(calls)) {
            return "done";
          }

          // The next step's text starts a new paragraph of the draft, after a step that wrote some.
          if (text !== "") {
            yield* write("\n\n");
          }

          return yield* step(n + 1);
        });

      return yield* step(earlier + 1);
    });

    /** Every turn ends: done, failed with a short reason, or interrupted. */
    const end = (turnId: TurnId) => (exit: Exit.Exit<"done" | "waiting", TurnError>) =>
      advance(
        turnId,
        Exit.match(exit, {
          onSuccess: (ended) =>
            ended === "waiting" ? Event.cases.Wait.make({}) : Event.cases.Finish.make({}),
          onFailure: (cause) =>
            Cause.hasInterruptsOnly(cause) ? Event.cases.Interrupt.make({}) : failureOf(cause),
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
          return yield* answer(thread, agent, instructions, turnId).pipe(
            // The next model answers when one fails; a turn fails only when the last one does.
            Effect.withExecutionPlan(
              ExecutionPlan.make(
                ...Array.map(models.chain(Array.ensure(agent.model ?? [])), (provide) => ({
                  provide,
                  while: providerFailed,
                })),
              ),
            ),
            Effect.ensuring(forget(threadId)),
          );
        });

        return yield* lock.withPermit(running);
      }).pipe(Effect.onExit(end(turnId)), Effect.scoped);

    const post = Effect.fn("Threads.post")(function* (
      threadId: ThreadId,
      messageId: MessageId,
      text: string,
    ) {
      const thread = yield* store.get(threadId);

      yield* agents.get(thread.agentId);

      const turnId = TurnId.fromUuid(yield* random.uuidV7());
      const now = yield* DateTime.now;

      const yours = Message.make({
        id: messageId,
        threadId,
        turnId,
        author: Author.cases.You.make({}),
        parts: [{ type: "text", text }],
        createdAt: now,
      });

      const queued = Turn.make({
        id: turnId,
        threadId,
        trigger: Trigger.cases.You.make({}),
        status: "queued",
        createdAt: now,
        updatedAt: now,
      });

      // Uninterruptible, so a stored turn always gets its fiber. A message stored already has its turn.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const stored = yield* store.queue(queued, yours);

          if (stored.turnId === turnId) {
            yield* changed(threadId);
            yield* FiberMap.run(turns, turnId, run(threadId, turnId));
          }

          return stored;
        }),
      );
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
        Array.contains(unfinishedStatuses, status),
      );

      // Newest first, so stopping the running turn never lets a queued one start.
      yield* Effect.forEach(Array.reverse(unfinished), ({ id }) => cancel(id));
    });

    // A turn left running by the last process ends interrupted, never replayed: the model call or a tool may have
    // half happened. Queued turns run, oldest first, each behind its thread's lock. A waiting turn has no fiber to
    // restart: it waits on its approvals.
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
