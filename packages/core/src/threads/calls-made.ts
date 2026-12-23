import type { Approval } from "@goodbots/domain/approval";
import type { Message } from "@goodbots/domain/message";
import { callIdIn } from "@goodbots/domain/message";
import { askEvery } from "@goodbots/domain/rule";
import { Array, Option, Record, Result } from "effect";

/**
 * How many of a tool's `made` calls count, when the last one you were asked about is the `asked`th: none is 0. A step
 * cut short stores no call that asked, as the next model writes that step again, so the stored calls can run past a
 * 10th that you never saw. The count stops just before it, so the next call asks: with 12 made and none asked about,
 * 9 count, and the next is the 10th.
 */
export const counted = (made: number, asked: number) => {
  const nextToAsk = (Math.floor(asked / askEvery) + 1) * askEvery;

  return Math.min(made, nextToAsk - 1);
};

/** How many calls of each tool a turn's `steps` made, by the tool's name, given the turn's `approvals`. */
export const inSteps = (steps: ReadonlyArray<Message>, approvals: ReadonlyArray<Approval>) => {
  const askedIds = new Set(Array.map(approvals, ({ call }) => call.callId));

  const calls = Array.flatMap(steps, ({ id, parts }) =>
    Array.filterMap(parts, (part) =>
      part.type === "tool-call"
        ? Result.succeed({ name: part.name, wasAsked: askedIds.has(callIdIn(id, part.id)) })
        : Result.failVoid,
    ),
  );

  return Record.map(
    Array.groupBy(calls, ({ name }) => name),
    (ofTool) => {
      const lastAsked = Option.match(
        Array.findLastIndex(ofTool, ({ wasAsked }) => wasAsked),
        { onNone: () => 0, onSome: (index) => index + 1 },
      );

      return counted(ofTool.length, lastAsked);
    },
  );
};

export * as CallsMade from "./calls-made.ts";
