import { assert, it } from "vitest";
import { sinceWords } from "./status-words.ts";

/** The words, with "…" where the title of the call stands. */
const said = (about: Parameters<typeof sinceWords>[0]) => {
  const { before, after } = sinceWords(about);

  return [before && `${before}: ….`, after].filter(Boolean).join(" ");
};

it.each([
  [undefined, 0, ""],
  [undefined, 1, "Since then, one thread finished."],
  [
    { decision: "approved", isAfterStatus: true, waiting: undefined },
    6,
    "Since then, you approved: …. 6 threads finished too.",
  ],
  [
    { decision: "denied", isAfterStatus: true, waiting: { who: "Randal", left: 1 } },
    1,
    "Since then, you declined: …. Randal goes on once you answer the other one. One thread finished too.",
  ],
  [
    { decision: "denied", isAfterStatus: false, waiting: { who: "Randal", left: 2 } },
    2,
    "It may leave out that you declined: …. Randal goes on once you answer the others. Since then, 2 threads finished.",
  ],
] as const)("says what a status may not say: %o, %i", (missed, finishedThreads, words) => {
  assert.strictEqual(said({ missed, finishedThreads }), words);
});
