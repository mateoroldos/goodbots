import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { Agent, AgentId, AgentNotFound, ModelNotFound } from "@goodbots/domain/agent";
import {
  Author,
  contextOf,
  Message,
  MessageId,
  readOutside,
  textOf,
} from "@goodbots/domain/message";
import type { MessageIdTaken } from "@goodbots/domain/message";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type { Settings as Install } from "@goodbots/domain/settings";
import type { CommitId, StartThread, ThreadNotFound } from "@goodbots/domain/thread";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Requester } from "@goodbots/domain/approval";
import { written } from "@goodbots/domain/rule";
import type { Approval } from "@goodbots/domain/approval";
import { Event, Trigger, Turn, TurnId, unfinishedStatuses } from "@goodbots/domain/turn";
import type { TurnFailure } from "@goodbots/domain/turn";
import {
  Array,
  Cause,
  Context,
  DateTime,
  Effect,
  Equal,
  ExecutionPlan,
  Exit,
  Fiber,
  FiberMap,
  Layer,
  Match,
  Option,
  Predicate,
  RcMap,
  Ref,
  Scope,
  Result,
  Schema,
  Semaphore,
  Stream,
  String,
  Struct,
  SubscriptionRef,
} from "effect";
import type { Types } from "effect";
import { AiError, LanguageModel, Prompt } from "effect/ai";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { Agents } from "../agents/agents.ts";
import { Approvals } from "../approvals/approvals.ts";
import { Models } from "../models/models.ts";
import { Settings } from "../settings/settings.ts";
import { Steps } from "../steps/steps.ts";
import { Results } from "./results.ts";
import { Versions } from "../versions/versions.ts";
import { ProjectContext } from "./project-context.ts";
import { Summary } from "./summary.ts";
import { ProjectStore } from "../projects/project-store.ts";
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

/**
 * Where a thread stands: each change to its messages or turns counts `count` one up from when goodbots started,
 * which `run` names. A conversation read at a lower count, or in another run, is out of date.
 */
export interface Revision {
  readonly run: string;
  readonly count: number;
}

/** A thread as stored: its messages and its turns, oldest first, read at `revision`. */
export interface Conversation {
  readonly thread: Thread;
  readonly messages: ReadonlyArray<Message>;
  readonly turns: ReadonlyArray<Turn>;
  /**
   * Whether a turn running or waiting on you read outside goodbots: it asks before it changes anything there. The
   * mark ends with the turn.
   */
  readonly readOutside: boolean;
  readonly revision: Revision;
}

/** The reply a running turn has written so far. */
export interface Draft {
  readonly turnId: TurnId;
  readonly text: string;
}

/**
 * Every thread's revision count in this `run`, and every draft. A thread not changed since goodbots started has no
 * count, which counts as 0.
 */
export interface Followed {
  readonly run: string;
  readonly revisions: ReadonlyMap<ThreadId, number>;
  readonly drafts: ReadonlyMap<ThreadId, Draft>;
}

/** Conversations between you and an agent. Each thread runs one turn at a time, whoever sends. */
export interface Interface {
  readonly start: (input: StartThread) => Effect.Effect<Thread, AgentNotFound | ProjectNotFound>;
  /**
   * Stores your message and queues the turn it starts, then returns your message: `follow` shows the turn run.
   * You name the message, so posting it again stores and runs it once.
   * The turn asks the agent and stores its reply; your message stays if it fails. It ends interrupted only when
   * you stop it or goodbots stops. While a turn waits on you, your message joins it instead, and starts no turn.
   */
  readonly post: (
    threadId: ThreadId,
    messageId: MessageId,
    text: string,
  ) => Effect.Effect<Message, ThreadNotFound | AgentNotFound | MessageIdTaken>;
  /**
   * Stops the thread's unfinished turns: the one running, and those queued or waiting. Each ends interrupted, and what
   * it still asks you is denied in your name.
   */
  readonly stop: (threadId: ThreadId) => Effect.Effect<void, ThreadNotFound>;
  /** Newest first. */
  readonly list: Effect.Effect<ReadonlyArray<Thread>>;
  /** Oldest first. */
  readonly history: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Message>, ThreadNotFound>;
  /** The thread as stored now. */
  readonly conversation: (threadId: ThreadId) => Effect.Effect<Conversation, ThreadNotFound>;
  /**
   * Every thread's revision and draft now, then again after each change: one stream for all threads, so a reader
   * follows any of them at once, and reads a conversation again when its revision moves past it. A draft is the
   * reply a running turn has written so far, held in memory only: the turn stores the finished reply as a message,
   * and a turn that ends early drops it.
   */
  readonly follow: Stream.Stream<Followed>;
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

/** What a call answers when its turn stopped before it had a result: waiting on you, or running when goodbots stopped. */
const stopped =
  "The turn stopped before this call had a result: it may not have run, or it may have. Check before you repeat it.";

/** What a call answers when you denied it. */
const denied =
  "Denied by the user. It did not run. Don't retry it or reach the same result another way; ask the user.";

/** A message as the model reads it. Each step of the agent's goes back as the model wrote it, its tool results after it. */
const messagesOf = (entry: Message): ReadonlyArray<Prompt.MessageEncoded> =>
  Author.match(entry.author, {
    You: (): ReadonlyArray<Prompt.MessageEncoded> => [
      {
        role: "user",
        content: Option.match(contextOf(entry), {
          onNone: () => textOf(entry),
          onSome: (context) => `${ProjectContext.block(context)}\n\n${textOf(entry)}`,
        }),
      },
    ],
    Agent: (): ReadonlyArray<Prompt.MessageEncoded> => {
      const answered = Array.filter(entry.parts, (part) => part.type === "tool-result");

      // A call left without a result, in a turn that stopped, may or may not have run; providers want each call answered.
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
        content: Array.filter(
          entry.parts,
          (part) => part.type === "text" || part.type === "tool-call",
        ),
      };

      return Array.isReadonlyArrayNonEmpty(results)
        ? [step, { role: "tool" as const, content: results }]
        : [step];
    },
  });

/**
 * The prompt for a turn's next step: the agent's instructions, then the thread. With a summary, the latest one
 * stands in for every message before the one it keeps from, and carries the latest context they came with.
 */
const promptOf = (instructions: string, history: ReadonlyArray<Message>) => {
  const { previous, rest } = Summary.unsummarised(history);
  const kept = Array.head(rest);

  const context = ProjectContext.latest(
    Array.takeWhile(history, ({ id }) => Option.isNone(kept) || id !== kept.value.id),
  );

  return Prompt.make([
    { role: "system", content: instructions },
    ...Option.match(previous, {
      onNone: (): ReadonlyArray<Prompt.MessageEncoded> => [],
      onSome: (text): ReadonlyArray<Prompt.MessageEncoded> => [
        {
          role: "user",
          content: Array.join(
            [
              `${Summary.lead}\n\n${text}`,
              ...Array.map(Option.toArray(context), ProjectContext.block),
            ],
            "\n\n",
          ),
        },
      ],
    }),
    ...Array.flatMap(rest, messagesOf),
  ]);
};

/**
 * Asked of the model on a turn's last step. Its tools stay offered, as a changed tool set costs the provider's cache;
 * a tool it calls anyway doesn't run: it answers that tools are off, and the turn ends there.
 */
const lastStep =
  "This is the last step this turn allows. Answer now without calling tools: say what you did, and what is left to do.";

/** What a call answers when the agent's rules never allow its tool. */
const refused = "This agent's rules don't allow this tool. It did not run.";

/** What a call answers when `goodbots.yaml`'s rules never allow its tool. */
const refusedByInstall = "goodbots.yaml's rules don't allow this tool. It did not run.";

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

/** The calls a step's model made for goodbots to run, as they're stored. */
const callsOf = (parts: ReadonlyArray<Steps.Part>) =>
  Array.filterMap(parts, (part) =>
    part.type === "tool-call" && !part.providerExecuted
      ? Result.succeed({
          type: "tool-call" as const,
          id: part.id,
          name: part.name,
          params: part.params,
        })
      : Result.failVoid,
  );

/** The results of the calls goodbots ran in a step, as they're stored. */
const resultsOf = (parts: ReadonlyArray<Steps.Part>) =>
  Array.filterMap(parts, (part) =>
    part.type === "tool-result" && !part.providerExecuted && !part.preliminary
      ? Result.succeed({
          type: "tool-result" as const,
          id: part.id,
          name: part.name,
          isFailure: part.isFailure,
          result: part.encodedResult,
          ...Struct.pick(part, ["readOutside"]),
        })
      : Result.failVoid,
  );

/** The parts that say what a step called, what ran, and what waited on you. */
const callParts: ReadonlySet<string> = new Set([
  "tool-call",
  "tool-result",
  "tool-approval-request",
]);

/** How providers say a prompt holds more than the model does. */
const tooLong =
  /prompt is too long|context limit|context_length_exceeded|maximum context length|context window|too many tokens|exceeds the maximum number of tokens/i;

/** Whether a step failed because its prompt holds more than the model does. */
const overflowed = (error: TurnFailed | EmptyReply | ThreadNotFound) =>
  Schema.is(TurnFailed)(error) &&
  Schema.is(AiError.InvalidRequestError)(error.reason) &&
  tooLong.test(error.reason.description ?? "");

/** Whether the next model should answer: its provider failed, not a tool, which would fail the next model too. */
const providerFailed = (error: TurnFailed | EmptyReply | ThreadNotFound) =>
  Schema.is(TurnFailed)(error) && !toolReasons.has(error.reason._tag);

/** The field that records `version`, left out when there is none. */
const startedOn = Option.match({
  onNone: () => ({}),
  onSome: (version: CommitId) => ({ startedOn: version }),
});

/** The models `agent` thinks with: its own, else the install's. */
const modelsOf = (agent: Agent, install: Install): Array.NonEmptyReadonlyArray<string> => {
  if (agent.model === undefined) {
    return install.model;
  }

  return String.isString(agent.model) ? Array.of(agent.model) : agent.model;
};

/** What a call to `tool` answers, when the rules written for `agent`, its own or the install's, never allow it. */
const refusal = (agent: Agent, install: Install, tool: string) =>
  Option.map(
    Option.filter(
      written({ rules: agent.rules, install: install.rules }, tool),
      ({ rule }) => rule === "never",
    ),
    ({ by }) => (Predicate.isTagged(by, "InstallFile") ? refusedByInstall : refused),
  );

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ThreadStore.Service;
    const projects = yield* ProjectStore.Service;
    const agents = yield* Agents.Service;
    const versions = yield* Versions.Service;
    const models = yield* Models.Service;
    const settings = yield* Settings.Service;

    const approvals = yield* Approvals.Service;
    const scope = yield* Scope.Scope;

    // Stop and resume settle a waiting turn one at a time: each sees the other's write, and its fiber.
    const control = yield* Semaphore.make(1);
    const steps = yield* Steps.Service;
    const random = yield* SecureRandom;

    const locks = yield* RcMap.make({
      lookup: (_: ThreadId) => Semaphore.make(1),
      idleTimeToLive: "1 minute",
    });

    /** Turns that are queued or running. Closing the layer's scope interrupts them. */
    const turns = yield* FiberMap.make<TurnId, "done" | "waiting", TurnError>();

    /** Each thread's draft, while its turn writes a reply. */
    const drafts = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, Draft>>(new Map());

    /** Names this run of goodbots, from the layer's start, which revision counts start from. */
    const thisRun = yield* random.uuidV7();

    /** How many times each thread changed since the layer started. */
    const revisions = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, number>>(new Map());

    // Each write moves its thread's revision after it lands, so a reader that `follow` wakes reads the write.
    const changed = (threadId: ThreadId) =>
      SubscriptionRef.update(revisions, (current) =>
        new Map(current).set(threadId, (current.get(threadId) ?? 0) + 1),
      );

    const advance = (turnId: TurnId, event: Event) =>
      Effect.tap(store.advance(turnId, event), ({ threadId }) => changed(threadId));

    /**
     * The agent and the install's settings as they are now, once edits made outside goodbots are saved, and the
     * version that holds both. A turn reads them here once, so every step runs on the same ones. An edit that
     * lands during the read moves the version, so it reads again; after three reads it names no version rather than
     * one that may not hold what it read.
     */
    const readAgent = Effect.fn("Threads.readAgent")(function* (agentId: AgentId) {
      const read = Effect.gen(function* () {
        const before = yield* versions.current;
        const found = yield* Effect.result(agents.get(agentId));
        const install = yield* settings.current;
        // With no version to name there is nothing to compare, and a second try would log why twice.
        const after = Option.isSome(before) ? yield* versions.current : before;

        return { found, install, version: before, isSettled: Equal.equals(before, after) };
      });

      const { found, install, version, isSettled } = yield* Effect.repeat(read, {
        until: ({ isSettled }) => isSettled,
        times: 2,
      });

      return { found, install, version: isSettled ? version : Option.none() };
    });

    const start = Effect.fn("Threads.start")(function* (input: StartThread) {
      const { found, version } = yield* readAgent(input.agentId);

      yield* Effect.fromResult(found);

      const thread = Thread.make({
        ...input,
        ...startedOn(version),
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
     * Stores what a step cut short already called, so the next model, or the next turn, doesn't run it again: each
     * call with its result, or, without one, that it may have run; on the last step, where tools don't run, that it
     * didn't. Calls that waited on you never ran, so they go.
     */
    const keepRan = (
      thread: Thread,
      turnId: TurnId,
      last: boolean,
      seen: ReadonlyArray<Steps.Part>,
    ) =>
      Effect.gen(function* () {
        const held = new Set(
          Array.filterMap(seen, (part) =>
            part.type === "tool-approval-request"
              ? Result.succeed(part.toolCallId)
              : Result.failVoid,
          ),
        );

        const calls = Array.filter(callsOf(seen), ({ id }) => !held.has(id));
        const results = resultsOf(seen);

        if (!Array.isReadonlyArrayNonEmpty(calls)) {
          return;
        }

        const answered = Array.map(calls, ({ id, name }) =>
          Option.getOrElse(
            Array.findFirst(results, (result) => result.id === id),
            () => ({
              type: "tool-result" as const,
              id,
              name,
              isFailure: true,
              result: last ? unanswered(true) : stopped,
            }),
          ),
        );

        yield* store.append(
          Message.make({
            id: MessageId.fromUuid(yield* random.uuidV7()),
            threadId: thread.id,
            turnId,
            author: Author.cases.Agent.make({ agentId: thread.agentId }),
            parts: [...calls, ...answered],
            createdAt: yield* DateTime.now,
          }),
        );

        yield* changed(thread.id);
      }).pipe(Effect.orDie);

    /**
    /** The thread's messages as the agent's models read them, and the smallest window among those models. */
    const readable = (thread: Thread, agent: Agent, install: Install) =>
      Effect.gen(function* () {
        const window = yield* models.window(modelsOf(agent, install));

        return { history: Results.bounded(yield* store.history(thread.id), window), window };
      });

    /**
     * Summarises the thread's older messages when `Summary.plan` finds the next prompt near the smallest window
     * among the agent's models, or at once when `over`, as the model said the prompt is too long; so the next prompt
     * is the summary and the newer messages. The model the turn is on writes the summary, without tools. Answers whether
     * it did: when it can't, the step goes on with the whole thread.
     */
    const compact = Effect.fn("Threads.compact")(function* (
      thread: Thread,
      agent: Agent,
      instructions: string,
      turnId: TurnId,
      install: Install,
      over: boolean,
    ) {
      const planned = Summary.plan({
        instructions,
        ...(yield* readable(thread, agent, install)),
        over,
      });

      if (Option.isNone(planned)) {
        return false;
      }

      const written = yield* LanguageModel.streamText({ prompt: planned.value.prompt }).pipe(
        Stream.runCollect,
        Effect.option,
      );

      const { text, usage } = Summary.writtenOf(Option.getOrElse(written, () => []));

      if (text === "") {
        yield* Effect.logWarning("Couldn't summarise the thread; the step reads all of it.").pipe(
          Effect.annotateLogs({ threadId: thread.id }),
        );

        return false;
      }

      const summary = Message.make({
        id: MessageId.fromUuid(yield* random.uuidV7()),
        threadId: thread.id,
        turnId,
        author: Author.cases.Agent.make({ agentId: thread.agentId }),
        parts: [{ type: "summary", text, keptFrom: planned.value.keptFrom }],
        createdAt: yield* DateTime.now,
      });

      yield* store.append(
        Option.match(usage, {
          onNone: () => summary,
          onSome: (counted) => Message.make({ ...summary, usage: counted }),
        }),
      );

      yield* changed(thread.id);

      return true;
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
      install: Install,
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
        (message) =>
          message.turnId === turnId &&
          Author.guards.Agent(message.author) &&
          !Summary.summarises(message),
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

          yield* compact(thread, agent, instructions, turnId, install, false);

          // Whether the model streamed anything: a refused prompt streams nothing, so asking again repeats nothing.
          const heard = yield* Ref.make(false);

          const request = Effect.gen(function* () {
            const { history } = yield* readable(thread, agent, install);
            const prompt = promptOf(instructions, history);

            return steps
              .stream(
                thread,
                {
                  rules: agent.rules,
                  install: install.rules,
                  readOutside: install.webMark && readOutside(history, turnId),
                },
                last ? Prompt.concat(prompt, Prompt.make(lastStep)) : prompt,
                last,
              )
              .pipe(
                Stream.mapError(
                  (error) => new TurnFailed({ threadId: thread.id, reason: error.reason }),
                ),
              );
          });

          const ask = Effect.gen(function* () {
            // The step's calls and results as they arrive: tools run while the model still streams, so a step that
            // fails or stops partway may have run some, which the next model must see.
            const ran = yield* Ref.make<ReadonlyArray<Steps.Part>>([]);

            return yield* Stream.unwrap(request).pipe(
              Stream.tap(() => Ref.set(heard, true)),
              Stream.tap((part) => (part.type === "text-delta" ? write(part.delta) : Effect.void)),
              Stream.tap((part) =>
                callParts.has(part.type) ? Ref.update(ran, Array.append(part)) : Effect.void,
              ),
              Stream.runCollect,
              Effect.onError(() =>
                Effect.flatMap(Ref.get(ran), (seen) => keepRan(thread, turnId, last, seen)),
              ),
            );
          });

          // A model that refuses the prompt as too long is asked once more, the thread summarised.
          const parts = yield* ask.pipe(
            Effect.catchIf(overflowed, (error) =>
              Effect.gen(function* () {
                const summarised =
                  !(yield* Ref.get(heard)) &&
                  (yield* compact(thread, agent, instructions, turnId, install, true));

                return summarised ? yield* ask : yield* error;
              }),
            ),
          );

          const text = String.trim(
            Array.join(
              Array.filterMap(parts, (part) =>
                part.type === "text-delta" ? Result.succeed(part.delta) : Result.failVoid,
              ),
              "",
            ),
          );

          const calls = callsOf(parts);
          const results = resultsOf(parts);

          // Calls the agent's rules held back: refused at once when they never allow the tool, else asked of you.
          const held = Array.filter(calls, ({ id }) =>
            Array.some(
              parts,
              (part) => part.type === "tool-approval-request" && part.toolCallId === id,
            ),
          );

          const isRefused = ({ name }: { readonly name: string }) =>
            Option.isSome(refusal(agent, install, name));

          const never = Array.filter(held, isRefused);
          const asked = Array.filter(held, (call) => !isRefused(call));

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
                      ? Option.getOrElse(refusal(agent, install, name), () => refused)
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
              requester: Requester.cases.Agent.make({
                agentId: thread.agentId,
                threadId: thread.id,
                turnId,
              }),
              call: { name, params, callId: id },
            };

            if (thread.projectId !== undefined) {
              request.projectId = thread.projectId;
            }

            // What the model wrote before its calls says why it makes them.
            if (text !== "") {
              request.reason = text;
            }

            const call = Array.findFirst(
              parts,
              (part) => part.type === "tool-call" && part.id === id,
            );

            if (Option.isSome(call) && call.value.ruledBy !== undefined) {
              request.ruledBy = call.value.ruledBy;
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
      ).pipe(
        // You may have decided its calls before it waited, so a waiting turn checks at once, after this fiber ends.
        Effect.tap((ended) =>
          ended.status === "waiting"
            ? Effect.forkIn(tryResume(ended).pipe(Effect.catchCause(Effect.logError)), scope)
            : Effect.void,
        ),
        Effect.orDie,
      );

    /**
     * Waits for the thread's lock, then answers with the agent as it is then. However it ends, the turn's
     * status says so.
     */
    const run = (threadId: ThreadId, turnId: TurnId) =>
      Effect.gen(function* () {
        const lock = yield* RcMap.get(locks, threadId);

        const running = Effect.gen(function* () {
          const read = yield* Effect.exit(
            Effect.gen(function* () {
              const thread = yield* store.get(threadId);

              return { thread, ...(yield* readAgent(thread.agentId)) };
            }),
          );

          const version = Exit.match(read, {
            onFailure: () => Option.none(),
            onSuccess: ({ version }) => version,
          });

          // Before whatever went wrong in the read fails the turn: only a turn that started can fail.
          yield* advance(turnId, Event.cases.Start.make(startedOn(version))).pipe(Effect.orDie);

          const { thread, found, install } = yield* read;
          const { agent, instructions } = yield* Effect.fromResult(found);

          return yield* reply(thread, agent, instructions, turnId, install);
        });

        return yield* lock.withPermit(running);
      }).pipe(Effect.onExit(end(turnId)), Effect.scoped);

    /** The turn's next steps, from those stored, with the agent's models in turn. */
    const reply = (
      thread: Thread,
      agent: Agent,
      instructions: string,
      turnId: TurnId,
      install: Install,
    ) =>
      // The draft goes once the reply is stored, or the turn ends without one.
      answer(thread, agent, instructions, turnId, install).pipe(
        // The next model answers when one fails; a turn fails only when the last one does.
        Effect.withExecutionPlan(
          ExecutionPlan.make(
            ...Array.map(models.chain(modelsOf(agent, install)), (provide) => ({
              provide,
              while: providerFailed,
            })),
          ),
        ),
        Effect.ensuring(forget(thread.id)),
      );

    /**
     * Goes on with a resumed turn behind its thread's lock: answers each call its last step asked about as you
     * decided, then takes the next step. An approved call runs once, unless the agent's rules now never allow it.
     * Outside the model's fallbacks, so a model that fails doesn't run it again.
     */
    const resume = (
      thread: Thread,
      turnId: TurnId,
      decided: ReadonlyArray<Approval>,
      found: Result.Result<Agents.Definition, AgentNotFound>,
      install: Install,
    ) =>
      Effect.gen(function* () {
        const lock = yield* RcMap.get(locks, thread.id);

        const resuming = Effect.gen(function* () {
          const { agent, instructions } = yield* Effect.fromResult(found);

          const last = yield* Effect.fromOption(
            Array.findLast(
              yield* store.history(thread.id),
              (message) =>
                message.turnId === turnId &&
                Author.guards.Agent(message.author) &&
                !Summary.summarises(message),
            ),
          ).pipe(Effect.orDie);

          const asked = Array.filter(
            last.parts,
            (part) =>
              part.type === "tool-call" &&
              !Array.some(
                last.parts,
                (other) => other.type === "tool-result" && other.id === part.id,
              ),
          );

          yield* Effect.forEach(
            Array.filterMap(asked, (part) =>
              part.type === "tool-call" ? Result.succeed(part) : Result.failVoid,
            ),
            (call) =>
              Effect.gen(function* () {
                const approved = Array.some(
                  decided,
                  ({ call: { callId }, status }) => callId === call.id && status === "approved",
                );

                // A call that fails answers the model with why, like a failure inside a step.
                const refusedAs = refusal(agent, install, call.name);

                const answered = !approved
                  ? { isFailure: true, result: denied }
                  : Option.isSome(refusedAs)
                    ? { isFailure: true, result: refusedAs.value }
                    : yield* steps
                        .call(thread, call)
                        .pipe(
                          Effect.catch((error) =>
                            Effect.succeed({ isFailure: true, result: error.message }),
                          ),
                        );

                // Stored as each call ends, so one that ran keeps its result whatever the next one does.
                yield* store.answer(last.id, [
                  { type: "tool-result", id: call.id, name: call.name, ...answered },
                ]);
                yield* changed(thread.id);
              }),
          );

          return yield* reply(thread, agent, instructions, turnId, install);
        });

        return yield* lock.withPermit(resuming);
      }).pipe(Effect.onExit(end(turnId)), Effect.scoped);

    /** Resumes a waiting turn once you decided every call it asked about; until then it waits. */
    const tryResume = (turn: Turn): Effect.Effect<void> =>
      Effect.gen(function* () {
        const thread = yield* store.get(turn.threadId);

        const asked = yield* approvals.requestedBy(
          Requester.cases.Agent.make({
            agentId: thread.agentId,
            threadId: thread.id,
            turnId: turn.id,
          }),
        );

        if (Array.some(asked, ({ status }) => status === "pending")) {
          return;
        }

        // The status moves from waiting once, so of two resumes at once only one goes on.
        const { found, install, version } = yield* readAgent(thread.agentId);

        const resumedOn = Option.match(version, {
          onNone: () => ({}),
          onSome: (commit) => ({ resumedOn: commit }),
        });

        const resumed = yield* advance(turn.id, Event.cases.Resume.make(resumedOn)).pipe(
          Effect.as(true),
          Effect.catchTag("TurnConflict", () => Effect.succeed(false)),
        );

        if (resumed) {
          // The fiber that waited may still be ending; running the turn's next one now would interrupt it.
          yield* Option.match(yield* FiberMap.get(turns, turn.id), {
            onNone: () => Effect.void,
            onSome: Fiber.await,
          });

          yield* FiberMap.run(turns, turn.id, resume(thread, turn.id, asked, found, install));
        }
      }).pipe(Effect.orDie, (effect) => control.withPermit(effect));

    const post = Effect.fn("Threads.post")(function* (
      threadId: ThreadId,
      messageId: MessageId,
      text: string,
    ) {
      const thread = yield* store.get(threadId);

      yield* agents.get(thread.agentId);

      const turnId = TurnId.fromUuid(yield* random.uuidV7());
      const now = yield* DateTime.now;

      // A project thread's agent reads where the project stands with your first message, then once it changed.
      const context = yield* Option.match(Option.fromNullishOr(thread.projectId), {
        onNone: () => Effect.succeed(Option.none<string>()),
        onSome: (projectId) =>
          Effect.gen(function* () {
            const told = ProjectContext.latest(yield* store.history(threadId));
            const current = ProjectContext.of(yield* projects.get(projectId).pipe(Effect.orDie));

            return Option.contains(told, current) ? Option.none<string>() : Option.some(current);
          }),
      });

      const yours = Message.make({
        id: messageId,
        threadId,
        turnId,
        author: Author.cases.You.make({}),
        parts: [
          ...Array.map(Option.toArray(context), (told) => ({
            type: "context" as const,
            text: told,
          })),
          { type: "text", text },
        ],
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

      // Uninterruptible, so a stored turn always gets its fiber. A message stored already has its turn. Under
      // `control`, so a waiting turn can't resume between finding it and joining it.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const waiting = Array.findLast(
            yield* store.turns(threadId),
            ({ status }) => status === "waiting",
          );

          // A turn that waits on you takes your message too: once you decide, its next step reads the results, then
          // your message, and answers both. Its approvals stay yours to decide; Stop is how you drop them.
          if (Option.isSome(waiting)) {
            const stored = yield* store.join(Message.make({ ...yours, turnId: waiting.value.id }));

            yield* changed(threadId);

            return stored;
          }

          const stored = yield* store.queue(queued, yours);

          if (stored.turnId === turnId) {
            yield* changed(threadId);
            yield* FiberMap.run(turns, turnId, run(threadId, turnId));
          }

          return stored;
        }).pipe((effect) => control.withPermit(effect)),
      );
    });

    /**
     * Interrupts the turn's fiber, if it has one, then cancels the turn if it is still unfinished: a fiber already
     * ending as it was interrupted may have left it waiting.
     */
    const cancel = (turnId: TurnId) =>
      Effect.andThen(
        FiberMap.remove(turns, turnId),
        advance(turnId, Event.cases.Cancel.make({})).pipe(
          Effect.catchTag("TurnConflict", () => Effect.void),
          Effect.orDie,
        ),
      ).pipe((effect) => control.withPermit(effect));

    /** You stopped the turn, so what it still asks of you is denied, in your name. */
    const denyAsked = (thread: Thread, turnId: TurnId) =>
      Effect.gen(function* () {
        const asked = yield* approvals.requestedBy(
          Requester.cases.Agent.make({ agentId: thread.agentId, threadId: thread.id, turnId }),
        );

        yield* Effect.forEach(
          Array.filter(asked, ({ status }) => status === "pending"),
          ({ id }) =>
            approvals.decide(id, "denied", Actor.cases.You.make({})).pipe(
              // You approved it at the same moment; the turn is stopped either way.
              Effect.catchTag("ApprovalConflict", () => Effect.void),
              Effect.orDie,
            ),
        );
      });

    const stop = Effect.fn("Threads.stop")(function* (threadId: ThreadId) {
      const thread = yield* store.get(threadId);

      const unfinished = Array.filter(yield* store.turns(threadId), ({ status }) =>
        Array.contains(unfinishedStatuses, status),
      );

      // Newest first, so stopping the running turn never lets a queued one start. Each turn's cancel and denials go
      // together: a stop cut off between them, by its request ending, would leave approvals nothing settles.
      yield* Effect.forEach(Array.reverse(unfinished), ({ id }) =>
        Effect.uninterruptible(Effect.andThen(cancel(id), denyAsked(thread, id))),
      );
    });

    // Subscribed before the waiting turns are read, so a decision between the two still resumes its turn.
    const decisions = yield* approvals.decisions;

    yield* Effect.forkScoped(
      Stream.runForEach(decisions, ({ requester }) =>
        Requester.guards.Agent(requester)
          ? Effect.flatMap(store.turns(requester.threadId), (turns) =>
              Effect.forEach(
                Array.filter(
                  turns,
                  ({ id, status }) => id === requester.turnId && status === "waiting",
                ),
                tryResume,
              ),
            ).pipe(Effect.catchCause(Effect.logError))
          : Effect.void,
      ),
    );

    // A turn left running by the last process ends interrupted, never replayed: the model call or a tool may have
    // half happened. Queued turns run, oldest first, each behind its thread's lock. A waiting turn goes on if you
    // decided its calls but goodbots stopped before it went on.
    const unfinished = yield* store.unfinished;

    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "running"),
      ({ id }) => advance(id, Event.cases.Interrupt.make({})).pipe(Effect.orDie),
    );

    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "queued"),
      (turn) => FiberMap.run(turns, turn.id, run(turn.threadId, turn.id)),
    );

    // A bad row is logged, not fatal: the server still starts, and the turn stays waiting.
    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "waiting"),
      (turn) => tryResume(turn).pipe(Effect.catchCause(Effect.logError)),
    );

    // The revision first: a change after it counts higher, so a reader never takes a stale read for a current one.
    const read = (threadId: ThreadId) =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(revisions);

        const thread = yield* store.get(threadId);
        const messages = yield* store.history(threadId);
        const turns = yield* store.turns(threadId);
        const { webMark } = yield* settings.current;

        return {
          thread,
          messages,
          turns,
          readOutside:
            webMark &&
            Array.some(
              turns,
              ({ id, status }) =>
                (status === "running" || status === "waiting") && readOutside(messages, id),
            ),
          revision: { run: thisRun, count: current.get(threadId) ?? 0 },
        };
      });

    return Service.of({
      start,
      post,
      stop,
      list: store.list,
      history: store.history,
      conversation: read,
      follow: Stream.zipLatestWith(
        SubscriptionRef.changes(revisions),
        SubscriptionRef.changes(drafts),
        (revisions, drafts) => ({ run: thisRun, revisions, drafts }),
      ),
    });
  }),
);

export * as Threads from "./threads.ts";
