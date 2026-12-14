import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { AgentNotFound } from "@goodbots/domain/agent";
import type { Exchange } from "@goodbots/domain/message";
import { Author, Message, MessageId, textOf } from "@goodbots/domain/message";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type { StartThread, ThreadNotFound } from "@goodbots/domain/thread";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Array, Context, DateTime, Effect, Layer, RcMap, Schema, Semaphore, String } from "effect";
import { AiError, LanguageModel, Prompt } from "effect/ai";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { Agents } from "../agents/agents.ts";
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

/** Conversations between you and an agent. Each thread runs one turn at a time, whoever sends. */
export interface Interface {
  readonly start: (input: StartThread) => Effect.Effect<Thread, AgentNotFound | ProjectNotFound>;
  /** One turn: stores your message, asks the agent, stores its reply. Your message stays if the turn fails. */
  readonly send: (
    threadId: ThreadId,
    text: string,
  ) => Effect.Effect<Exchange, ThreadNotFound | AgentNotFound | TurnFailed | EmptyReply>;
  /** Newest first. */
  readonly list: Effect.Effect<ReadonlyArray<Thread>>;
  /** Oldest first. */
  readonly history: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Message>, ThreadNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Threads") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ThreadStore.Service;
    const agents = yield* Agents.Service;
    const model = yield* LanguageModel.LanguageModel;
    const random = yield* SecureRandom;

    const locks = yield* RcMap.make({
      lookup: (_: ThreadId) => Semaphore.make(1),
      idleTimeToLive: "1 minute",
    });

    const message = (threadId: ThreadId, author: Author, text: string) =>
      Effect.gen(function* () {
        return Message.make({
          id: MessageId.fromUuid(yield* random.uuidV7()),
          threadId,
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

    const turn = Effect.fn("Threads.turn")(function* (threadId: ThreadId, text: string) {
      const thread = yield* store.get(threadId);
      const { instructions } = yield* agents.get(thread.agentId);

      const yours = yield* message(threadId, Author.cases.You.make({}), text);

      yield* store.append(yours);

      const history = yield* store.history(threadId);

      const prompt = Prompt.make([
        { role: "system", content: instructions },
        ...Array.map(history, (entry) =>
          Author.match(entry.author, {
            You: () => ({ role: "user" as const, content: textOf(entry) }),
            Agent: () => ({ role: "assistant" as const, content: textOf(entry) }),
          }),
        ),
      ]);

      const response = yield* model
        .generateText({ prompt })
        .pipe(Effect.mapError((error) => new TurnFailed({ threadId, reason: error.reason })));

      const replyText = String.trim(response.text);

      if (replyText === "") {
        return yield* new EmptyReply({ threadId });
      }

      const reply = yield* message(
        threadId,
        Author.cases.Agent.make({ agentId: thread.agentId }),
        replyText,
      );

      yield* store.append(reply);

      return { yours, reply };
    });

    const send = Effect.fn("Threads.send")(function* (threadId: ThreadId, text: string) {
      const lock = yield* RcMap.get(locks, threadId);

      return yield* lock.withPermit(turn(threadId, text));
    }, Effect.scoped);

    return Service.of({ start, send, list: store.list, history: store.history });
  }),
);

export * as Threads from "./threads.ts";
