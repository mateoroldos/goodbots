import { assert, it } from "@effect/vitest";
import { Array, Option } from "effect";
import { Event, next, Status } from "./turn.ts";

const unfinished = ["queued", "running", "waiting"];

it.prop("a finished turn takes no event", [Status, Event], ([status, event]) => {
  if (!Array.contains(unfinished, status)) {
    assert.isTrue(Option.isNone(next(status, event)));
  }
});

it.prop("you can cancel any unfinished turn", [Status], ([status]) => {
  if (Array.contains(unfinished, status)) {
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
