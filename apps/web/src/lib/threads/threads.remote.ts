import { resolve } from "$app/paths";
import { command, form, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Threads } from "@goodbots/core/threads";
import { ProjectTools } from "@goodbots/core/project-tools";
import type { Message, ToolCallPart } from "@goodbots/domain/message";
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

/**
 * A tool the agent called in a reply: what it did, said the way you would, and whether it failed. Its id joins the
 * step's message id to the call's, as some providers reuse call ids across steps.
 */
export interface ToolLine {
  readonly id: string;
  readonly label: string;
  readonly failed: boolean;
}

/**
 * One row of the conversation as the page shows it: your message, or what a turn has answered so far. A reply's
 * tool calls ride in its row, so the row stays one item while the turn runs.
 */
export interface Line {
  readonly id: string;
  readonly kind: "yours" | "working" | "agent" | "problem" | "stopped";
  readonly text: string;
  readonly tools: ReadonlyArray<ToolLine>;
}

/** A tool call as you'd say it. A tool without its own label shows its name. */
const labelOf = ({ name, params }: ToolCallPart) =>
  Match.value(name).pipe(
    Match.when(ProjectTools.SetProjectStatus.name, () =>
      // Params the tool refuses, a blank status among them, read as no status.
      Option.match(
        Schema.decodeUnknownOption(ProjectTools.SetProjectStatus.parametersSchema)(params),
        {
          onNone: () => "Set the project's status",
          onSome: ({ status }) => `Set the project's status: ${status}`,
        },
      ),
    ),
    Match.orElse(() => name),
  );

/** The tools a turn's steps called, in order, each with whether its result was a failure. */
const toolsOf = (turn: Turn, messages: ReadonlyArray<Message>): ReadonlyArray<ToolLine> =>
  Array.flatMap(messages, (message) => {
    if (message.turnId !== turn.id || !Author.guards.Agent(message.author)) {
      return [];
    }

    const failures = new Set(
      Array.filterMap(message.parts, (part) =>
        part.type === "tool-result" && part.isFailure ? Result.succeed(part.id) : Result.failVoid,
      ),
    );

    return Array.filterMap(message.parts, (part) =>
      part.type === "tool-call"
        ? Result.succeed({
            id: `${message.id}/${part.id}`,
            label: labelOf(part),
            failed: failures.has(part.id),
          })
        : Result.failVoid,
    );
  });

/**
 * Why a turn failed, for you. A sign-in problem gets a fixed hint; a limit or an outage says to wait; anything else
 * quotes the model's provider, which names what it refused.
 */
const problemOf = ({ failure, failureDetail }: Turn) =>
  Match.value(failure ?? "bug").pipe(
    Match.when(
      "signedOut",
      () =>
        "The model's provider refused goodbots. Set its API key and restart goodbots, or for chatgpt/ run bun run login:chatgpt.",
    ),
    Match.when(
      "limited",
      () =>
        `The model's provider is limiting goodbots for now${failureDetail === undefined ? "" : `: ${failureDetail}`}. Wait, then send it again.`,
    ),
    Match.when(
      "unreachable",
      () => "The model's provider is down or unreachable. Send it again in a moment.",
    ),
    Match.when("agentMissing", () => "This thread's agent is gone from the workspace."),
    Match.when(
      "modelUnknown",
      () =>
        "This agent's model isn't one goodbots knows. Write it as provider/model, with provider anthropic, openrouter, openai or chatgpt.",
    ),
    Match.when("emptyReply", () => "The agent answered with nothing. Send it again."),
    Match.when("refused", () =>
      failureDetail === undefined
        ? "The model couldn't answer. Send it again."
        : `The model couldn't answer: ${failureDetail}`,
    ),
    Match.when("bug", () => "Something broke in goodbots. The server log has it."),
    Match.exhaustive,
  );

/** Where a turn's reply goes: the reply, how the turn ended without one, or that it is running. */
const replyOf = (turn: Turn, messages: ReadonlyArray<Message>): Option.Option<Omit<Line, "id">> => {
  const tools = toolsOf(turn, messages);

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
    Match.when("running", () => Option.some({ kind: "working" as const, text: "", tools })),
    Match.when("failed", () =>
      Option.some({ kind: "problem" as const, text: problemOf(turn), tools }),
    ),
    Match.when("interrupted", () =>
      Option.some({ kind: "stopped" as const, text: "Stopped.", tools }),
    ),
    Match.when(
      () => text !== "" || Array.isReadonlyArrayNonEmpty(tools),
      () => Option.some({ kind: "agent" as const, text, tools }),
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
        ? Result.succeed({
            id: message.id,
            kind: "yours" as const,
            text: textOf(message),
            tools: [],
          })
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
