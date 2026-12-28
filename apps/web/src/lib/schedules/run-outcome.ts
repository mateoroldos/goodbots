import type { Threads } from "@goodbots/core/threads";
import { Author, textOf } from "@goodbots/domain/message";
import type { Run } from "@goodbots/domain/schedule";
import { Became } from "@goodbots/domain/schedule";
import { Trigger } from "@goodbots/domain/turn";
import { DateTime, Match } from "effect";
import { oneLine, readable, startOf } from "#lib/text/agent-text.ts";
import { problemOf } from "#lib/threads/lines.ts";

/** What a run came to: its colour, one word, and a sentence. */
export interface Outcome {
  readonly kind: "good" | "you" | "bad" | "quiet";
  readonly word: string;
  readonly text: string;
}

/** The most characters of an answer its line shows. */
const answerChars = 200;

/** What the turn that answers the schedule came to. What you wrote in the thread after it doesn't count. */
const ofThread = ({
  messages,
  turns,
}: Pick<Threads.Conversation, "messages" | "turns">): Outcome => {
  const turn = turns.find(({ trigger }) => Trigger.guards.Schedule(trigger));

  if (turn === undefined) {
    return { kind: "quiet", word: "Starting", text: "" };
  }

  const answer = messages
    .filter(({ turnId, author }) => turnId === turn.id && Author.guards.Agent(author))
    .map(textOf)
    .findLast((text) => text !== "");

  return Match.value(turn.status).pipe(
    Match.whenOr("queued", "running", (): Outcome => ({ kind: "good", word: "Working", text: "" })),
    Match.when("waiting", () => ({
      kind: "you" as const,
      word: "Needs you",
      text: "It asks you before it goes on.",
    })),
    Match.when("done", () => ({
      kind: "good" as const,
      word: "Done",
      text: readable(startOf(oneLine(answer ?? ""), answerChars)),
    })),
    Match.when("failed", () => ({ kind: "bad" as const, word: "Failed", text: problemOf(turn) })),
    Match.when("interrupted", () => ({
      kind: "bad" as const,
      word: "Stopped",
      text: "It stopped before it finished.",
    })),
    Match.exhaustive,
  );
};

/** What `run` came to. `conversation` is its thread's, once it started. */
export const outcomeOf = (
  run: Run,
  conversation: Pick<Threads.Conversation, "messages" | "turns"> | undefined,
): Outcome =>
  Became.match(run.became, {
    Due: (): Outcome => ({ kind: "quiet", word: "Starting", text: "" }),
    Started: (): Outcome => ofThread(conversation ?? { messages: [], turns: [] }),
    Skipped: (): Outcome => ({
      kind: "bad",
      word: "Skipped",
      text: "The run before it was still going.",
    }),
    Missed: ({ until }): Outcome => ({
      kind: "bad",
      word: "Missed",
      text: DateTime.isGreaterThan(until, run.dueAt)
        ? "goodbots was off for this date and others after it."
        : "goodbots was off.",
    }),
    AgentMissing: (): Outcome => ({
      kind: "bad",
      word: "Didn't start",
      text: "Its agent has no file goodbots can read.",
    }),
  });
