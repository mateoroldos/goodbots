import { assert, it } from "vitest";
import { canDecide, failureOf } from "./progress.ts";

it("a row keeps its button while your decision is on its way, though the list already dropped it", () => {
  assert.deepStrictEqual(
    [
      canDecide({ kind: "deciding" }, false),
      canDecide({ kind: "decided", decision: "approved" }, true),
      canDecide(undefined, true),
      canDecide(undefined, false),
    ],
    [true, false, true, false],
  );
});

it("a decision that failed says why while you can try again, and that it is decided once you can't", () => {
  const failed = { kind: "failed", message: "Couldn't reach goodbots." } as const;

  assert.deepStrictEqual(
    [
      failureOf(failed, true),
      failureOf(failed, false),
      failureOf({ kind: "decided", decision: "approved" }, false),
    ],
    ["Couldn't reach goodbots.", "This is already decided.", undefined],
  );
});
