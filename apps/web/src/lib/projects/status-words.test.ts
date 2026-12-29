import { assert, it } from "vitest";
import { endedWords, unheardWords } from "./status-words.ts";

it.each([
  [
    { decision: "denied", isAfterStatus: true, waiting: undefined },
    { before: "Written before you declined", after: undefined },
  ],
  [
    { decision: "approved", isAfterStatus: true, waiting: { who: "Randal", left: 1 } },
    {
      before: "Written before you approved",
      after: "Randal goes on once you answer the other one.",
    },
  ],
  [
    { decision: "denied", isAfterStatus: false, waiting: { who: "Randal", left: 2 } },
    {
      before: "May leave out that you declined",
      after: "Randal goes on once you answer the others.",
    },
  ],
] as const)("says which answer a status may miss: %o", (unheard, words) => {
  assert.deepStrictEqual(unheardWords(unheard), words);
});

it.each([
  [0, undefined],
  [1, "One thread ended since."],
  [10, "Ten threads ended since."],
  [11, "11 threads ended since."],
])("says how many threads ended since a status: %i", (ended, words) => {
  assert.strictEqual(endedWords(ended), words);
});
