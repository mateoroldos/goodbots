import { InstructionTools } from "@goodbots/core/instruction-tools";
import { Threads } from "@goodbots/core/threads";
import { ToolSource } from "@goodbots/core/tool-source";
import { FileContent } from "@goodbots/domain/file";
import type { Message, ToolResultPart, UnseenPart } from "@goodbots/domain/message";
import { Author, callIdIn, contextOf, filesOf, textOf } from "@goodbots/domain/message";
import type { Project } from "@goodbots/domain/project";
import type { Turn } from "@goodbots/domain/turn";
import { Array, DateTime, Match, Option, Result } from "effect";
import { oneLine, readable, startOf } from "#lib/text/agent-text.ts";
import type { CallLine } from "#lib/tools/call-view.ts";
import { noteOf } from "#lib/files/note-of.ts";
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
  /** Why a call of a tool goodbots didn't write failed, in short, or what no answer from it means. */
  readonly why: string | undefined;
}

/** The most characters of why a call failed that its line shows. */
const whyChars = 200;

/** Why a call failed, from its result: in the tool's words, or in goodbots' when it answered in the tool's place. */
const failureOf = (result: ToolResultPart) => {
  const { by, text } = ToolSource.said(result.result);

  if (by === "goodbots") {
    return Match.value(Threads.whyNotRun(result)).pipe(
      Match.when("refused", () => text),
      Match.when(
        "gone",
        () => "The tool was gone or didn't load once you approved it, so it didn't run.",
      ),
      Match.when(undefined, () =>
        ToolSource.isFailure(result.result)
          ? readable(startOf(oneLine(text), whyChars))
          : "It gave no result.",
      ),
      Match.exhaustive,
    );
  }

  const said = oneLine(text);

  // Whose words they are: a tool can say what goodbots would, such as that you denied it.
  return said === "" ? "It didn't say why." : `It said: ${readable(startOf(said, whyChars))}`;
};

/** A file you sent, with the size of the picture it is shown as, if it is one. */
export interface SentFile {
  readonly id: string;
  readonly name: string;
  /** What is worth knowing of it, such as how many pages it has. */
  readonly note: string | undefined;
  readonly picture: { readonly width: number; readonly height: number } | undefined;
  /** You deleted it since: only its name is left. */
  readonly isDeleted: boolean;
}

/** What you sent: words, files or both. */
export interface Yours {
  readonly id: string;
  readonly kind: "yours";
  readonly text: string;
  readonly files: ReadonlyArray<SentFile>;
}

/** What the agent was told with your message, or a summary it reads in place of the rows before it. */
export interface Note {
  readonly id: string;
  readonly kind: "sees" | "summary";
  readonly text: string;
}

/**
 * What a turn answered, up to your next message in it, with the tools it called. Only a turn's last reply says how far
 * the turn is; it stays one row while the turn runs.
 */
export interface Reply {
  readonly id: string;
  readonly turnId: string;
  readonly kind: "working" | "waiting" | "agent" | "problem" | "stopped";
  /** What the agent wrote. */
  readonly text: string;
  /** Where `text` starts in the turn's draft, which holds all the turn wrote. */
  readonly from: number;
  /** Why it isn't finished: its turn failed or was stopped, or the model reached its limit. */
  readonly ending?: string;
  readonly tools: ReadonlyArray<ToolLine>;
  /** The model that didn't take the pictures of your message, by its name, if so. */
  readonly unseenBy: string | undefined;
  /** What its finished tools did, in one line. */
  readonly done: string;
  /** The versions of the agent's file it made, changing its own instructions. */
  readonly instructed: ReadonlyArray<string>;
  /** The last reply of its turn so far. */
  readonly isLastOfTurn: boolean;
  /** When the turn started or, after waiting on you, went on. */
  readonly since: string;
}

/** One row of the conversation as the page shows it. */
export type Line = Yours | Note | Reply;

/** How far a call is: its result says, or its turn while it has none. */
const stateOf = ({ status }: Turn, result: ToolResultPart | undefined): ToolLine["state"] => {
  if (result !== undefined) {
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

  return Match.value(status).pipe(
    Match.when("waiting", () => "waiting" as const),
    Match.when("running", () => "running" as const),
    Match.orElse(() => "unanswered" as const),
  );
};

/** Why a call didn't work out, or what that means. */
const whyOf = (state: ToolLine["state"], result: ToolResultPart | undefined) => {
  if (state === "unanswered") {
    return "It may have gone through, or not: check before you ask for it again.";
  }

  return state === "failed" && result !== undefined ? failureOf(result) : undefined;
};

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

    return Array.filterMap(message.parts, (part) => {
      if (part.type !== "tool-call") {
        return Result.failVoid;
      }

      const result = message.parts.find(
        (other): other is ToolResultPart => other.type === "tool-result" && other.id === part.id,
      );

      const call = callLine(
        { call: part, isOutside: false },
        { project, memory: undefined, schedule: undefined },
      );

      const state = stateOf(turn, result);

      return Result.succeed({
        id: callIdIn(message.id, part.id),
        name: part.name,
        call,
        state,
        why: call.others && whyOf(state, result),
      });
    });
  });

/**
 * Why a turn failed, for you. A sign-in problem gets a fixed hint; a limit or an outage says to wait; anything else
 * quotes the model's provider, which names what it refused.
 */
export const problemOf = ({ failure, failureDetail }: Turn) =>
  Match.value(failure ?? "bug").pipe(
    Match.when(
      "signedOut",
      () =>
        "No model answered: goodbots has no key for it, or its provider refused the key. Connect one on the Model page.",
    ),
    Match.when("limited", () =>
      failureDetail === undefined
        ? "The model's provider is limiting goodbots for now. Wait, then try again."
        : `The model's provider is limiting goodbots. Wait, or fix what it says, then try again. It said: ${failureDetail}`,
    ),
    Match.when(
      "unreachable",
      () => "The model's provider is down or isn't answering. Try again in a moment.",
    ),
    Match.when("agentMissing", () => "This thread's agent had no file goodbots could read."),
    Match.when(
      "modelUnknown",
      () =>
        "This agent's model isn't one goodbots knows. Write it as provider/model, with provider anthropic, openrouter, openai or chatgpt.",
    ),
    Match.when("emptyReply", () => "The agent answered with nothing. Try again."),
    Match.when("refused", () =>
      failureDetail === undefined
        ? "The model couldn't answer. Try again."
        : `The model couldn't answer: ${failureDetail}`,
    ),
    Match.when("cutOff", () => "Cut off when goodbots restarted. Write in the thread to go on."),
    Match.when("bug", () => "Something broke in goodbots. The server log has it."),
    Match.exhaustive,
  );

/** What each step in `messages` wrote; a step that only called tools adds nothing. */
const saidIn = (messages: ReadonlyArray<Message>) =>
  Array.filter(
    Array.filterMap(messages, (message) =>
      Author.guards.Agent(message.author) ? Result.succeed(textOf(message)) : Result.failVoid,
    ),
    (step) => step !== "",
  );

/** A stretch of a turn between two of your messages: the agent's steps in it, and the turn's messages before them. */
interface Stretch {
  readonly id: string;
  readonly steps: ReadonlyArray<Message>;
  readonly before: ReadonlyArray<Message>;
  /** The turn's own for its last stretch; one before it is done. */
  readonly status: Turn["status"];
  readonly isLast: boolean;
}

/** Where a stretch's reply goes: the reply, how the turn ended without one, or that it is running. */
const replyOf = (
  turn: Turn,
  { id, steps, before, status, isLast }: Stretch,
  project: Project | undefined,
): Option.Option<Reply> => {
  const tools = toolsOf(turn, steps, project);

  const work = {
    id,
    turnId: turn.id,
    from: Array.join(
      Array.map(saidIn(before), (text) => `${text}\n\n`),
      "",
    ).length,
    tools,
    done: callsDone(
      Array.filterMap(tools, ({ name, state }) =>
        state === "done" ? Result.succeed(name) : Result.failVoid,
      ),
    ),
    unseenBy: Array.findLast(
      Array.flatMap(steps, ({ parts }) => parts),
      (part): part is typeof UnseenPart.Type => part.type === "unseen",
    ).pipe(
      Option.map(({ model }) => readable(model)),
      Option.getOrUndefined,
    ),
    instructed: Array.map(
      Array.flatMap(steps, ({ parts }) => InstructionTools.changesIn(parts)),
      ({ version }) => version,
    ),
    isLastOfTurn: isLast,
    since: DateTime.formatIso(turn.updatedAt),
  };

  const text = Array.join(saidIn(steps), "\n\n");

  const isCut = Array.some(steps, ({ parts }) =>
    Array.some(parts, (part) => part.type === "text" && part.isCut === true),
  );

  // How the turn ended comes first: a turn stopped or failed after some steps is not a finished reply.
  return Match.value(status).pipe(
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

/** A row, with the messages it shows. */
interface Row {
  readonly line: Line;
  readonly shows: ReadonlyArray<Message>;
}

/**
 * Each summary as a row, before the row of the first message the agent still reads word for word: your message's
 * row, or the reply its step is part of. A summary whose cut names no message goes where it was written.
 */
const withSummaries = (rows: ReadonlyArray<Row>, messages: ReadonlyArray<Message>) =>
  Array.reduce(messages, rows, (all, message) =>
    Array.reduce(message.parts, all, (placed, part) => {
      if (part.type !== "summary") {
        return placed;
      }

      const showing = (messageId: string) =>
        Array.findFirstIndex(placed, ({ shows }) =>
          Array.some(shows, ({ id }) => id === messageId),
        );

      const at = showing(part.keptFrom).pipe(
        Option.orElse(() => showing(message.id)),
        Option.getOrElse(() => placed.length),
      );

      const line = { id: message.id, kind: "summary" as const, text: part.text };

      return [...Array.take(placed, at), { line, shows: [] }, ...Array.drop(placed, at)];
    }),
  );

/** Yours, or what a schedule asks in your name. */
const isYours = ({ author }: Message) => !Author.guards.Agent(author);

/** Your message as a row, after what the agent was told about the project with it, word for word. */
const yoursOf = (message: Message, kept: ReadonlySet<string>): ReadonlyArray<Row> => [
  ...Array.map(Option.toArray(contextOf(message)), ({ text }) => ({
    line: { id: `${message.id}/sees`, kind: "sees" as const, text },
    shows: [message],
  })),
  {
    line: {
      id: message.id,
      kind: "yours",
      text: textOf(message),
      files: Array.map(filesOf(message), ({ fileId, name, content }) => ({
        id: fileId,
        name: readable(name),
        note: noteOf(content),
        picture: FileContent.guards.Picture(content)
          ? { width: content.width, height: content.height }
          : undefined,
        isDeleted: !kept.has(fileId),
      })),
    },
    shows: [message],
  },
];

/**
 * Each turn's messages from you and what the agent answered, in the order they happened, with each summary before the
 * rows it didn't cover. `kept` holds the files that aren't deleted. A row keeps its id from when it shows, a reply's from "working" to done, so the page changes
 * it in place: the scroller jumps to the top when one row replaces another.
 */
export const linesOf = (
  { messages, turns }: Pick<Threads.Conversation, "messages" | "turns">,
  project: Project | undefined,
  kept: ReadonlySet<string>,
) => {
  // Each turn's messages, found once, so a long thread costs one pass rather than one per turn.
  const byTurn = Array.groupBy(messages, ({ turnId }) => turnId);

  const rows = Array.flatMap(turns, (turn) => {
    const own = byTurn[turn.id] ?? [];

    const runs = Array.isReadonlyArrayNonEmpty(own)
      ? Array.groupWith(own, (one, other) => isYours(one) === isYours(other))
      : [];

    // After your last message stands how far the turn is, before the agent wrote anything there.
    const parts = Array.every(Array.takeRight(own, 1), isYours) ? [...runs, []] : runs;

    return Array.flatMap(parts, (part, i): ReadonlyArray<Row> =>
      Option.exists(Array.head(part), isYours)
        ? Array.flatMap(part, (message) => yoursOf(message, kept))
        : Array.map(
            Option.toArray(
              replyOf(
                turn,
                {
                  // The place among the turn's parts, as a message can join before the agent wrote anything.
                  id: i < 2 ? turn.id : `${turn.id}/${i}`,
                  steps: part,
                  before: Array.flatten(Array.take(runs, i)),
                  status: i === parts.length - 1 ? turn.status : "done",
                  isLast: i === parts.length - 1,
                },
                project,
              ),
            ),
            (line) => ({ line, shows: part }),
          ),
    );
  });

  return Array.map(withSummaries(rows, messages), ({ line }) => line);
};
