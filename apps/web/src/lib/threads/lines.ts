import { Threads } from "@goodbots/core/threads";
import type { Message } from "@goodbots/domain/message";
import { Author, callIdIn, contextOf, textOf } from "@goodbots/domain/message";
import type { Project } from "@goodbots/domain/project";
import type { Turn } from "@goodbots/domain/turn";
import { Array, DateTime, Match, Option, Result } from "effect";
import type { CallLine } from "#lib/tools/call-view.ts";
import { callLine } from "#lib/tools/call-view.ts";
import { callsDone } from "#lib/tools/calls-done.ts";

/**
 * A tool the agent called in a reply: what it does, said the way you would, and how far it is.
 */
export interface ToolLine {
  /** The call's name in its thread, which its approval holds. */
  readonly id: string;
  readonly name: string;
  readonly call: CallLine;
  /**
   * `stopped`: you stopped the agent before it ran. `unanswered`: its turn ended before it answered, or its service never did, so it may have run.
   */
  readonly state: "running" | "waiting" | "done" | "failed" | "denied" | "stopped" | "unanswered";
}

/** What you wrote, what the agent was told with it, or a summary the agent reads in place of the rows before it. */
export interface Note {
  readonly id: string;
  readonly kind: "yours" | "sees" | "summary";
  readonly text: string;
}

/** What a turn answered so far. It stays one row while the turn runs, with the tools it called. */
export interface Reply {
  readonly id: string;
  readonly kind: "working" | "waiting" | "agent" | "problem" | "stopped";
  /** What the agent wrote. */
  readonly text: string;
  /** Why it isn't finished: its turn failed or was stopped, or the model reached its limit. */
  readonly ending?: string;
  readonly tools: ReadonlyArray<ToolLine>;
  /** What its finished tools did, in one line. */
  readonly done: string;
  /** When the turn started or, after waiting on you, went on. */
  readonly since: string;
}

/** One row of the conversation as the page shows it. */
export type Line = Note | Reply;

/** The tools a turn's steps called, in order, each with how far it is. Takes the turn's messages. */
const toolsOf = (
  turn: Turn,
  messages: ReadonlyArray<Message>,
  project: Project | undefined,
): ReadonlyArray<ToolLine> =>
  Array.flatMap(messages, (message) => {
    if (!Author.guards.Agent(message.author)) {
      return [];
    }

    /** How far a call is: its result says, or its turn while it has none. */
    const stateOf = (callId: string): ToolLine["state"] => {
      const result = message.parts.find(
        (part) => part.type === "tool-result" && part.id === callId,
      );

      if (result?.type === "tool-result") {
        if (Threads.wasDenied(result)) {
          return "denied";
        }

        if (Threads.wasStopped(result)) {
          return "stopped";
        }

        if (Threads.mayHaveRun(result)) {
          return "unanswered";
        }

        return result.isFailure ? "failed" : "done";
      }

      return Match.value(turn.status).pipe(
        Match.when("waiting", () => "waiting" as const),
        Match.when("running", () => "running" as const),
        Match.orElse(() => "unanswered" as const),
      );
    };

    return Array.filterMap(message.parts, (part) =>
      part.type === "tool-call"
        ? Result.succeed({
            id: callIdIn(message.id, part.id),
            name: part.name,
            call: callLine({ call: part, isOutside: false }, { project, memory: undefined }),
            state: stateOf(part.id),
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

/**
 * Where a turn's reply goes: the reply, how the turn ended without one, or that it is running. Takes the turn's
 * messages.
 */
const replyOf = (
  turn: Turn,
  messages: ReadonlyArray<Message>,
  project: Project | undefined,
): Option.Option<Reply> => {
  const tools = toolsOf(turn, messages, project);

  const work = {
    id: turn.id,
    tools,
    done: callsDone(
      Array.filterMap(tools, ({ name, state }) =>
        state === "done" ? Result.succeed(name) : Result.failVoid,
      ),
    ),
    since: DateTime.formatIso(turn.updatedAt),
  };

  // A reply is its steps' text; a step that only called tools adds none.
  const text = Array.join(
    Array.filter(
      Array.filterMap(messages, (message) =>
        Author.guards.Agent(message.author) ? Result.succeed(textOf(message)) : Result.failVoid,
      ),
      (step) => step !== "",
    ),
    "\n\n",
  );

  const isCut = Array.some(messages, ({ parts }) =>
    Array.some(parts, (part) => part.type === "text" && part.isCut === true),
  );

  // How the turn ended comes first: a turn stopped or failed after some steps is not a finished reply.
  return Match.value(turn.status).pipe(
    Match.when("running", () => Option.some({ kind: "working" as const, text, ...work })),
    Match.when("waiting", () => Option.some({ kind: "waiting" as const, text, ...work })),
    Match.when("failed", () =>
      Option.some({ kind: "problem" as const, text, ending: problemOf(turn), ...work }),
    ),
    Match.when("interrupted", () =>
      Option.some({ kind: "stopped" as const, text, ending: "Stopped.", ...work }),
    ),
    Match.when(
      () => text !== "" || Array.isReadonlyArrayNonEmpty(tools),
      () =>
        Option.some({
          kind: "agent" as const,
          text,
          ...(isCut && { ending: "Cut short: the model reached its limit for one reply." }),
          ...work,
        }),
    ),
    Match.orElse(() => Option.none()),
  );
};

/**
 * Each summary as a row, before the row of the first message the agent still reads word for word: your message's
 * row, or the reply its step is part of. A summary whose cut names no message goes where it was written.
 */
const withSummaries = (lines: ReadonlyArray<Line>, messages: ReadonlyArray<Message>) =>
  Array.reduce(messages, lines, (rows, message) =>
    Array.reduce(message.parts, rows, (placed, part) => {
      if (part.type !== "summary") {
        return placed;
      }

      const target = Option.match(
        Array.findFirst(messages, ({ id }) => id === part.keptFrom),
        {
          onNone: () => message.turnId,
          onSome: (kept) => (Author.guards.You(kept.author) ? kept.id : kept.turnId),
        },
      );

      const at = Option.getOrElse(
        // Before what the agent saw with that message, which is the row above it.
        Array.findFirstIndex(placed, ({ id }) => id === `${target}/sees` || id === target),
        () => placed.length,
      );

      const row = { id: message.id, kind: "summary" as const, text: part.text };

      return [...Array.take(placed, at), row, ...Array.drop(placed, at)];
    }),
  );

/**
 * Each turn's message from you, then its reply, with each summary before the rows it didn't cover. The reply's row
 * keeps the turn's id from "working" to the reply, so the page changes one row in place: the scroller jumps to the
 * top when one row replaces another.
 */
export const linesOf = (
  { messages, turns }: Pick<Threads.Conversation, "messages" | "turns">,
  project: Project | undefined,
) => {
  // Each turn's messages, found once, so a long thread costs one pass rather than one per turn.
  const byTurn = Array.groupBy(messages, ({ turnId }) => turnId);

  const lines = Array.flatMap(turns, (turn): ReadonlyArray<Line> => {
    const own = byTurn[turn.id] ?? [];

    return [
      ...Array.flatMap(own, (message): ReadonlyArray<Line> =>
        Author.guards.You(message.author)
          ? [
              // What the agent was told about the project with this message, word for word.
              ...Array.map(Option.toArray(contextOf(message)), (text) => ({
                id: `${message.id}/sees`,
                kind: "sees" as const,
                text,
              })),
              { id: message.id, kind: "yours", text: textOf(message) },
            ]
          : [],
      ),
      ...Option.toArray(replyOf(turn, own, project)),
    ];
  });

  return withSummaries(lines, messages);
};
