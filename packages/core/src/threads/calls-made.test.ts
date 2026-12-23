import { assert, it } from "@effect/vitest";
import { CallsMade } from "./calls-made.ts";

it.each([
  { made: 8, asked: 0, counts: 8 },
  { made: 12, asked: 0, counts: 9 },
  { made: 12, asked: 10, counts: 12 },
  { made: 25, asked: 12, counts: 19 },
  { made: 25, asked: 20, counts: 25 },
])(
  "counts $counts of $made calls, the last asked about being $asked",
  ({ made, asked, counts }) => {
    assert.strictEqual(CallsMade.counted(made, asked), counts);
  },
);
