import { resolve } from "$app/paths";
import { command, form, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Threads } from "@goodbots/core/threads";
import type { Message } from "@goodbots/domain/message";
import { Author, MessageId, textOf } from "@goodbots/domain/message";
import type { Turn } from "@goodbots/domain/turn";
import { Text } from "@goodbots/domain/text";
import { StartThread, ThreadId } from "@goodbots/domain/thread";
import { error, invalid, redirect } from "@sveltejs/kit";
import { Array, Effect, Match, Option, Result, Schema, Stream, absurd } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";

/** Your threads, newest first. */
export const listThreads = query(() =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.list).pipe(
      Effect.map(Array.map(({ id, title }) => ({ id, title }))),
    ),
  ),
);

/** The agents you can start a thread with. */
export const listAgents = query(() =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.list).pipe(
      Effect.map(Array.map(({ id, name }) => ({ id, name }))),
    ),
  ),
);

/** One row of the conversation as the page shows it: your message, or what a turn has answered so far. */
export interface Line {
  readonly id: string;
  readonly kind: "yours" | "working" | "agent" | "problem" | "stopped";
  readonly text: string;
}

/**
 * Why a turn failed, for you. A sign-in problem gets a fixed hint; a limit or an outage says to wait; anything else
 * quotes the model's provider, which names what it refused.
 */
const problemOf = ({ failure, failureDetail }: Turn) =>
  Match.value(failure).pipe(
    Match.when(
      "AuthenticationError",
      () =>
        "The model's provider refused goodbots. Set its API key and restart goodbots, or for chatgpt/ run bun run login:chatgpt.",
    ),
    Match.when(
      (reason) => reason === "RateLimitError" || reason === "QuotaExhaustedError",
      () =>
        `The model's provider is limiting goodbots for now: ${failureDetail ?? failure}. Wait, then send it again.`,
    ),
    Match.when(
      (reason) => reason === "InternalProviderError" || reason === "NetworkError",
      () => "The model's provider is down or unreachable. Send it again in a moment.",
    ),
    Match.when("AgentNotFound", () => "This thread's agent is gone from the workspace."),
    Match.when(
      "ModelNotFound",
      () =>
        "This agent's model isn't one goodbots knows. Write it as provider/model, with provider anthropic, openrouter, openai or chatgpt.",
    ),
    Match.when("Threads.EmptyReply", () => "The agent answered with nothing. Send it again."),
    Match.orElse(() =>
      failureDetail === undefined
        ? "The model couldn't answer. Send it again."
        : `The model couldn't answer: ${failureDetail}`,
    ),
  );

/** Where a turn's reply goes: the reply, how the turn ended without one, or that it is running. */
const replyOf = (turn: Turn, messages: ReadonlyArray<Message>): Option.Option<Omit<Line, "id">> => {
  // A reply is its steps' text; a step that only called tools adds none.
  const text = Array.join(
    Array.filter(
      Array.filterMap(messages, (message) =>
        message.turnId === turn.id && Author.guards.Agent(message.author)
          ? Result.succeed(textOf(message))
          : Result.failVoid,
      ),
      (step) => step !== "",
    ),
    "\n\n",
  );

  // How the turn ended comes first: a turn stopped or failed after some steps is not a finished reply.
  return Match.value(turn.status).pipe(
    Match.when("running", () => Option.some({ kind: "working" as const, text: "" })),
    Match.when("failed", () => Option.some({ kind: "problem" as const, text: problemOf(turn) })),
    Match.when("interrupted", () => Option.some({ kind: "stopped" as const, text: "Stopped." })),
    Match.when(
      () => text !== "",
      () => Option.some({ kind: "agent" as const, text }),
    ),
    Match.orElse(() => Option.none()),
  );
};

/**
 * Each turn's message from you, then its reply. The reply's row keeps the turn's id from "working" to the reply, so
 * the page changes one row in place: the scroller jumps to the top when one row replaces another.
 */
const linesOf = ({ messages, turns }: Threads.Conversation) =>
  Array.flatMap(turns, (turn): ReadonlyArray<Line> => [
    ...Array.filterMap(messages, (message) =>
      message.turnId === turn.id && Author.guards.You(message.author)
        ? Result.succeed({ id: message.id, kind: "yours" as const, text: textOf(message) })
        : Result.failVoid,
    ),
    ...Option.match(replyOf(turn, messages), {
      onSome: (reply) => [{ id: turn.id, ...reply }],
      onNone: () => [],
    }),
  ]);

/**
 * A thread's title, its agent's name, its lines, and whether a turn is queued or running, kept current while
 * the page is open.
 */
export const conversation = query.live(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.live(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const agents = yield* Agents.Service;

      return threads.watch(threadId).pipe(
        Stream.mapEffect((current) =>
          agents.get(current.thread.agentId).pipe(
            Effect.map(({ agent }) => agent.name),
            Effect.orElseSucceed(() => "Its agent"),
            Effect.map((agent) => ({
              title: current.thread.title,
              agent,
              lines: linesOf(current),
              working: Array.some(
                current.turns,
                ({ status }) => status === "queued" || status === "running",
              ),
            })),
          ),
        ),
      );
    }).pipe(Stream.unwrap),
    () => error(404, "This thread doesn't exist."),
  ),
);

/**
 * The reply the thread's agent is writing, while it writes. Sent at most every 100ms: each value carries the whole
 * reply so far, and the page shows only the latest.
 */
export const draft = query.live(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.live(
    Threads.Service.use((threads) => Effect.succeed(threads.draft(threadId))).pipe(
      Stream.unwrap,
      Stream.buffer({ capacity: 1, strategy: "sliding" }),
      Stream.throttle({ cost: () => 1, units: 1, duration: "100 millis" }),
      Stream.map(Option.getOrUndefined),
    ),
    absurd,
  ),
);

/** Starts a thread and opens it. */
export const startThread = form(Schema.toStandardSchemaV1(StartThread), (input, issue) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.start(input)),
    (failure) =>
      Match.valueTags(failure, {
        AgentNotFound: () =>
          invalid(issue.agentId("That agent's file is gone from the workspace.")),
        ProjectNotFound: () => error(404, "That project doesn't exist."),
      }),
  ).then((thread) =>
    listThreads()
      .refresh()
      .then(() => redirect(303, resolve("/threads/[threadId]", { threadId: thread.id }))),
  ),
);

/** Sends your message. The conversation shows the turn it starts. */
export const sendMessage = form(
  Schema.toStandardSchemaV1(
    Schema.Struct({ threadId: ThreadId, messageId: MessageId, text: Text }),
  ),
  ({ threadId, messageId, text }, issue) =>
    CoreRuntime.run(
      Threads.Service.use((threads) => Effect.asVoid(threads.post(threadId, messageId, text))),
      (failure) =>
        Match.valueTags(failure, {
          ThreadNotFound: () => error(404, "This thread doesn't exist."),
          AgentNotFound: () =>
            invalid(issue.text("This thread's agent is gone from the workspace.")),
          MessageIdTaken: () => error(422, "This message's id belongs to another message."),
        }),
    ),
);

/** Stops what the thread's agent is doing: the turn running and the ones queued behind it. */
export const stopThread = command(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.stop(threadId)),
    () => error(404, "This thread doesn't exist."),
  ),
);
