import { assert, it } from "vitest";
import { sinceWords } from "./status-words.ts";

const written = {};

it.each([
  [
    { written, unheard: undefined, ended: 0 },
    { unheard: undefined, ended: undefined },
  ],
  [
    { written, unheard: { isAfterStatus: true, waiting: { who: "Randal", left: 2 } }, ended: 0 },
    {
      unheard: "Written before your latest answer. Randal goes on once you answer the others.",
      ended: undefined,
    },
  ],
  [
    { written, unheard: { isAfterStatus: true, waiting: { who: "Randal", left: 1 } }, ended: 1 },
    {
      unheard: "Written before your latest answer. Randal goes on once you answer the other one.",
      ended: "One thread ended since.",
    },
  ],
  [
    { written, unheard: { isAfterStatus: false, waiting: undefined }, ended: 9 },
    { unheard: "May leave out an answer you gave.", ended: "Nine threads ended since." },
  ],
  [
    { written, unheard: undefined, ended: 10 },
    { unheard: undefined, ended: "10 threads ended since." },
  ],
  [
    { written: undefined, unheard: undefined, ended: 0 },
    { unheard: undefined, ended: undefined },
  ],
  [
    { written: undefined, unheard: undefined, ended: 2 },
    { unheard: undefined, ended: "No agent has set a status yet." },
  ],
  [
    { written: undefined, unheard: { isAfterStatus: true, waiting: undefined }, ended: 2 },
    { unheard: "No agent has set a status yet.", ended: undefined },
  ],
])("says what happened since a status, and no more: %o", (since, words) => {
  assert.deepStrictEqual(sinceWords(since), words);
});
