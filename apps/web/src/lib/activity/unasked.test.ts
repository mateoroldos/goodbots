import { expect, it } from "vitest";
import { unaskedToday } from "#lib/activity/unasked.ts";

it.each([
  { count: 0, who: [], said: "No agent went ahead without asking today" },
  { count: 1, who: ["Randal"], said: "Randal went ahead once without asking today" },
  { count: 14, who: ["Randal"], said: "Randal went ahead 14 times without asking today" },
  { count: 3, who: ["Randal", "Mia"], said: "2 agents went ahead 3 times without asking today" },
])("$said", ({ said, ...unasked }) => {
  const { subject, rest } = unaskedToday(unasked);

  expect(`${subject} ${rest}`).toBe(said);
});
