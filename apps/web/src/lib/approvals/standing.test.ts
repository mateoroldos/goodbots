import { assert, it } from "vitest";
import type { Progress } from "./standing.ts";
import { failureOf, isUndecided, placeUnder, standingOf } from "./standing.ts";

const deciding: Progress = { kind: "deciding", decision: "approved" };
const approved: Progress = { kind: "decided", decision: "approved" };
const failed: Progress = { kind: "failed", message: "Couldn't reach goodbots." };

it.each([
  ["waits on you", undefined, true, { isUndecided: true, failure: undefined }],
  ["was decided elsewhere", undefined, false, { isUndecided: false, failure: undefined }],
  [
    "left the list before your answer came",
    deciding,
    false,
    { isUndecided: true, failure: undefined },
  ],
  ["is decided and still listed", approved, true, { isUndecided: false, failure: undefined }],
  [
    "failed and still waits",
    failed,
    true,
    { isUndecided: true, failure: "Couldn't reach goodbots." },
  ],
  [
    "failed and was decided since",
    failed,
    false,
    { isUndecided: false, failure: "This is already decided." },
  ],
])("an approval that %s", (_, progress, isWaiting, expected) => {
  const standing = standingOf(progress, isWaiting);

  assert.deepStrictEqual(
    { isUndecided: isUndecided(standing), failure: failureOf(standing) },
    expected,
  );
});

const under = (progress: Progress | undefined) =>
  placeUnder([{ id: "apr_1", standing: standingOf(progress, true) }]);

it("a place changes when what stands above it goes, or starts to say a failure", () => {
  assert.strictEqual(under(deciding), under(undefined));
  assert.notStrictEqual(under(failed), under(undefined));
  assert.notStrictEqual(under(undefined), placeUnder([]));
});
