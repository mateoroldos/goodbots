import { resolve } from "$app/paths";
import { command, form, getRequestEvent, query } from "$app/server";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import type { Message } from "@goodbots/domain/message";
import { Author, contextOf, FirstMessage, MessageId, textOf } from "@goodbots/domain/message";
import type { Project } from "@goodbots/domain/project";
import type { Turn } from "@goodbots/domain/turn";
import { unfinishedStatuses } from "@goodbots/domain/turn";
import { ThreadId } from "@goodbots/domain/thread";
import { error, invalid, redirect } from "@sveltejs/kit";
import { Array, DateTime, Effect, Match, Option, Result, Schema, Stream, absurd } from "effect";
import type { CallLine } from "#lib/tools/call-view.ts";
import { callDoing, callLine } from "#lib/tools/call-view.ts";
import { callsDone } from "#lib/tools/calls-done.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Written } from "#lib/threads/written.ts";

/** Your threads, newest first, each with its agent's id, its project's, if it has one, and when it started. */
export const listThreads = query(() =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.list).pipe(
      Effect.map(
        Array.map(({ id, title, named, agentId, projectId, createdAt }) => ({
          id,
          title,
          // Its first message, cut: not a name anyone gave it yet.
          isUnnamed: named === "message",
          agentId,
          projectId,
          startedAt: DateTime.formatIso(createdAt),
        })),
      ),
    ),
  ),
);

/**
 * A tool the agent called in a reply: what it does, said the way you would, and how far it is. Its id joins the step's
 * message id to the call's, as some providers reuse call ids across steps.
 */
export interface ToolLine {
  readonly id: string;
  /** The call's own id, which its approval holds. */
  readonly callId: string;
  readonly name: string;
  readonly call: CallLine;
  /** `unanswered`: its turn ended before it answered, so it may have run. */
  readonly state: "running" | "waiting" | "done" | "failed" | "denied" | "unanswered";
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
  /** Why it isn't finished, when its turn failed or was stopped. */
  readonly ending?: string;
  readonly tools: ReadonlyArray<ToolLine>;
  /** What its finished tools did, in one line. */
  readonly done: string;
  /** When the turn started or, after waiting on you, went on. */
  readonly since: string;
}

/** What an agent is writing: the turn it answers, the reply so far, and what it does meanwhile, when a tool runs. */
export interface Draft {
  readonly turnId: string;
  readonly text: string;
  readonly doing: string | undefined;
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
            id: `${message.id}/${part.id}`,
            callId: part.id,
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
      () => Option.some({ kind: "agent" as const, text, ...work }),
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
const linesOf = ({ messages, turns }: Threads.Conversation, project: Project | undefined) => {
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

/**
 * A thread's title, its project, its agent's name, or its id once no file has it, its lines, whether its turn read
 * outside goodbots, whether a turn is unfinished, which you can stop, and the revision it was read at. A page reads it
 * again once `followInstall` shows a later revision.
 */
export const conversation = query(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const agents = yield* Agents.Service;

      const current = yield* threads.conversation(threadId);
      const all = yield* Projects.Service.use((projects) => projects.list);
      const project = all.find(({ id }) => id === current.thread.projectId);

      const agent = yield* agents.get(current.thread.agentId).pipe(
        Effect.map(({ agent }) => ({ name: agent.name, isGone: false })),
        Effect.orElseSucceed(() => ({ name: current.thread.agentId, isGone: true })),
      );

      return {
        title: current.thread.title,
        isUnnamed: current.thread.named === "message",
        project: project && { id: project.id, title: project.title },
        agent: agent.name,
        agentId: current.thread.agentId,
        agentIsGone: agent.isGone,
        lines: linesOf(current, project),
        readOutside: current.readOutside,
        working: Array.some(current.turns, ({ status }) =>
          Array.contains(unfinishedStatuses, status),
        ),
        revision: current.revision,
      };
    }),
    () => error(404, "This thread doesn't exist."),
  ),
);

/**
 * What changed in this run of goodbots, kept current while a page is open: every thread's revision, the reply each
 * agent is writing with what it does meanwhile, the threads whose agent is at work, and how many changes with activity were written. It takes no argument, so a tab holds one
 * connection for it, opened by the layout: Kit closes a live query's connection only once the browser collects it,
 * and the browser allows six per address. Sent at most every 100ms.
 */
export const followInstall = query.live(() =>
  CoreRuntime.live(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const log = yield* ActivityLog.Service;

      return Stream.zipLatest(threads.follow, log.follow);
    }).pipe(
      Stream.unwrap,
      Stream.buffer({ capacity: 1, strategy: "sliding" }),
      Stream.throttle({ cost: () => 1, units: 1, duration: "100 millis" }),
      Stream.map(([{ run, revisions, drafts, working }, activity]) => ({
        run,
        revisions: Object.fromEntries(revisions),
        // The first call running names what the agent does.
        drafts: Object.fromEntries(
          Array.map(
            [...drafts],
            ([
              threadId,
              {
                turnId,
                text,
                calls: [first],
              },
            ]): [string, Draft] => [threadId, { turnId, text, doing: first && callDoing(first) }],
          ),
        ),
        working: Array.fromIterable(working),
        activity,
      })),
    ),
    absurd,
  ),
);

/**
 * Starts a thread with your first message. The writing box opens it, if you are still there; without scripts, the
 * answer does.
 */
export const startThread = form(
  Schema.toStandardSchemaV1(Schema.Struct({ ...FirstMessage.fields, text: Written })),
  (input, issue) =>
    CoreRuntime.run(
      Threads.Service.use((threads) => threads.startWith(input)),
      (failure) =>
        Match.valueTags(failure, {
          AgentNotFound: () =>
            invalid(issue.agentId("That agent's file is gone from the workspace.")),
          ProjectNotFound: () => error(404, "That project doesn't exist."),
          MessageIdTaken: () => error(422, "This message's id belongs to another message."),
        }),
    ).then(({ id: threadId }) =>
      listThreads()
        .refresh()
        .then(() =>
          getRequestEvent().isRemoteRequest
            ? { threadId }
            : redirect(303, resolve("/threads/[threadId]", { threadId })),
        ),
    ),
);

/** Sends your message, and shows it with the turn it starts. */
export const sendMessage = form(
  Schema.toStandardSchemaV1(
    Schema.Struct({ threadId: ThreadId, messageId: MessageId, text: Written }),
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
    ).then(() => conversation(threadId).refresh()),
);

/** Gives the thread the title you wrote. */
export const renameThread = form(
  Schema.toStandardSchemaV1(Schema.Struct({ threadId: ThreadId, title: Schema.String })),
  ({ threadId, title }, issue) => {
    // As typed, spaces around it and all: a title has none.
    const trimmed = title.trim();

    if (trimmed === "") {
      invalid(issue.title("Write a title."));
    }

    return CoreRuntime.run(
      Threads.Service.use((threads) => threads.rename(threadId, trimmed)),
      () => error(404, "This thread doesn't exist."),
    ).then(() => Promise.all([conversation(threadId).refresh(), listThreads().refresh()]));
  },
);

/** Stops what the thread's agent is doing: the turn running and the ones queued behind it. */
export const stopThread = command(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.stop(threadId)),
    () => error(404, "This thread doesn't exist."),
  ).then(() => conversation(threadId).refresh()),
);
