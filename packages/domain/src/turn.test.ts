import { assert, it } from "@effect/vitest";
import { Array, DateTime, Option, Schema } from "effect";
import { ThreadId } from "./thread.ts";
import {
  Event,
  next,
  Status,
  Trigger,
  Turn,
  TurnFailure,
  TurnId,
  unfinishedStatuses,
} from "./turn.ts";

it.prop(
  "a finished turn takes no event, but that a failed one is tried again",
  [Status, Event],
  ([status, event]) => {
    if (!Array.contains(unfinishedStatuses, status)) {
      assert.deepStrictEqual(
        next(status, event),
        status === "failed" && Event.guards.TryAgain(event) ? Option.some("queued") : Option.none(),
      );
    }
  },
);

it.prop("you can cancel any unfinished turn", [Status], ([status]) => {
  if (Array.contains(unfinishedStatuses, status)) {
    assert.deepStrictEqual(next(status, Event.cases.Cancel.make({})), Option.some("interrupted"));
  }
});

it.prop(
  "only a running turn finishes, fails or waits for you",
  [Status, Event],
  ([status, event]) => {
    if (Event.guards.Finish(event) || Event.guards.Fail(event) || Event.guards.Wait(event)) {
      assert.strictEqual(Option.isSome(next(status, event)), status === "running");
    }
  },
);

it.prop(
  "a turn holds a failure exactly when it failed, and a provider's words only with one",
  [
    Status,
    Schema.Struct({
      failure: Schema.optionalKey(TurnFailure),
      failureDetail: Schema.optionalKey(Schema.String),
    }),
  ],
  ([status, failed]) => {
    const at = DateTime.makeUnsafe("2026-12-11T12:00:00Z");

    const made = Turn.makeOption({
      id: TurnId.fromUuid("019b0000-0000-7000-8000-000000000001"),
      threadId: ThreadId.fromUuid("019b0000-0000-7000-8000-000000000002"),
      trigger: Trigger.cases.You.make({}),
      status,
      ...failed,
      createdAt: at,
      updatedAt: at,
    });

    assert.strictEqual(
      Option.isSome(made),
      (status === "failed") === (failed.failure !== undefined) &&
        (failed.failureDetail === undefined || failed.failure !== undefined),
    );
  },
);
