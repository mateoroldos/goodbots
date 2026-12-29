import { assert, it } from "@effect/vitest";
import { AgentId } from "@goodbots/domain/agent";
import type { Part } from "@goodbots/domain/message";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Option } from "effect";
import { StepPrompt } from "./step-prompt.ts";

const uuid = (n: number) => `0193b2c4-5d6e-7f80-9a1b-00000000000${n}`;

const you = Author.cases.You.make({});
const agent = Author.cases.Agent.make({ agentId: AgentId.make("randal") });

const message = (n: number, author: Author, createdAt: string, part: Part) =>
  Message.make({
    id: MessageId.fromUuid(uuid(n)),
    threadId: ThreadId.fromUuid(uuid(1)),
    turnId: TurnId.fromUuid(uuid(1)),
    author,
    parts: [part],
    createdAt: DateTime.toUtc(DateTime.makeUnsafe(createdAt)),
  });

const text = (words: string) => ({ type: "text" as const, text: words });

const madrid = Option.some(DateTime.zoneMakeNamedUnsafe("Europe/Madrid"));

/** The text of your side of the prompt for `history`, where goodbots takes `zone` for yours. */
const read = (
  history: ReadonlyArray<Message>,
  zone: Option.Option<DateTime.TimeZone.Named> = madrid,
) =>
  StepPrompt.of("You plan trips.", history, zone, new Map(), false).content.flatMap(
    ({ role, content }) =>
      role === "user" ? content.map((part) => (part.type === "text" ? part.text : "")) : [],
  );

const asked = message(1, you, "2026-12-28T23:30:00Z", text("Remind me tomorrow."));
const answered = message(2, agent, "2026-12-28T23:31:00Z", text("Done."));

it("says when you sent each message, by your clocks, also once a summary stands in for it", () => {
  const sent = "[Sent Tuesday, 29 December 2026 at 00:30, Europe/Madrid time]";

  assert.deepStrictEqual(read([asked, answered]), [`${sent}\n\nRemind me tomorrow.`]);

  const summary = message(3, agent, "2026-12-29T10:00:00Z", {
    type: "summary",
    text: "They want a reminder.",
    keptFrom: answered.id,
  });

  assert.deepStrictEqual(read(Array.append([asked, answered], summary)), [
    `The earlier part of this thread, summarised to save room. You no longer see the pictures it names:\n\nThey want a reminder.\n\n${sent}`,
  ]);
});
