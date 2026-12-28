import { AgentId } from "@goodbots/domain/agent";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { Became, Run, RunId, ScheduleId } from "@goodbots/domain/schedule";
import { ThreadId } from "@goodbots/domain/thread";
import type { Status } from "@goodbots/domain/turn";
import { Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import { DateTime } from "effect";
import { assert, it } from "vitest";
import { outcomeOf } from "./run-outcome.ts";

const uuid = (n: number) => `0193b2c4-5d6e-7f80-9a1b-00000000000${n}`;
const noon = DateTime.makeUnsafe("2026-12-11T12:00:00Z");
const threadId = ThreadId.fromUuid(uuid(1));

const run = Run.make({
  id: RunId.fromUuid(uuid(1)),
  scheduleId: ScheduleId.fromUuid(uuid(1)),
  dueAt: noon,
  by: "clock",
  became: Became.cases.Started.make({ threadId }),
});

const turn = (n: number, trigger: Trigger, status: Status) =>
  Turn.make({
    id: TurnId.fromUuid(uuid(n)),
    threadId,
    trigger,
    status,
    createdAt: noon,
    updatedAt: noon,
  });

const answer = (n: number, turnId: number, text: string) =>
  Message.make({
    id: MessageId.fromUuid(uuid(n)),
    threadId,
    turnId: TurnId.fromUuid(uuid(turnId)),
    author: Author.cases.Agent.make({ agentId: AgentId.make("randal") }),
    parts: [{ type: "text", text }],
    createdAt: noon,
  });

it("says what the schedule's own turn ended with, whatever you asked after it", () => {
  assert.deepStrictEqual(
    outcomeOf(run, {
      turns: [
        turn(1, Trigger.cases.Schedule.make({}), "done"),
        turn(2, Trigger.cases.You.make({}), "running"),
      ],
      messages: [
        answer(1, 1, "Looking."),
        answer(2, 1, "All is\nfine."),
        answer(3, 2, "One moment."),
      ],
    }),
    { kind: "good", word: "Done", text: "All is fine." },
  );
});
