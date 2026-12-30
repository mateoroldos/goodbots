import type { Rhythm } from "@goodbots/domain/schedule";
import { afterEach, assert, it, vi } from "vitest";
import { dateWords, rhythmHere, rhythmWords, schedulesHeadline } from "./schedule-words.ts";

afterEach(() => void vi.unstubAllEnvs());

const every = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const rhythms: ReadonlyArray<readonly [Rhythm, string]> = [
  [{ days: every, times: ["07:00"] }, "Every day at 07:00"],
  [
    { days: ["friday", "monday", "tuesday", "thursday", "wednesday"], times: ["18:30", "07:00"] },
    "Weekdays at 07:00 and 18:30",
  ],
  [{ days: ["sunday"], times: ["09:00"] }, "Every Sunday at 09:00"],
  [{ days: ["sunday", "monday"], times: ["09:00"] }, "Monday and Sunday at 09:00"],
  [
    { days: every, times: ["12:00", "08:00", "09:00", "10:00", "11:00"] },
    "Every day, 5 times from 08:00 to 12:00",
  ],
  [{ monthDays: [1], times: ["09:00"] }, "Every month on the 1st at 09:00"],
  [{ monthDays: [22, 13, 3], times: ["09:00"] }, "Every month on the 3rd, 13th and 22nd at 09:00"],
  [{ monthDays: [30], times: ["09:00"] }, "Every month on the 30th or its last day, at 09:00"],
  [{ monthDays: [31], times: ["09:00"] }, "On the last day of every month at 09:00"],
  [{ everyMinutes: 5 }, "Every 5 minutes, 288 runs a day"],
  [{ everyMinutes: 60 }, "Every hour, 24 runs a day"],
  [{ everyMinutes: 420 }, "Every 7 hours, about 3 runs a day"],
  [{ everyMinutes: 2880 }, "Every 48 hours"],
  [{ date: "2026-06-01", time: "07:00" }, "Once, on Monday 1 June 2026 at 07:00"],
];

it.each(rhythms)("says a rhythm in words: %o", (rhythm, words) => {
  assert.strictEqual(rhythmWords(rhythm), words);
});

// 23:30 on Monday 1 June 2026 in Madrid, where it is Tuesday already in Tokyo.
const now = Date.parse("2026-06-01T21:30:00Z");

it.each([
  ["2026-06-01T21:45:00Z", "Europe/Madrid", "today at 23:45"],
  ["2026-06-02T05:00:00Z", "Europe/Madrid", "tomorrow at 07:00"],
  ["2026-06-02T05:00:00Z", "Asia/Tokyo", "today at 14:00"],
  ["2026-06-07T05:00:00Z", "Europe/Madrid", "Sunday at 07:00"],
  ["2026-06-08T05:00:00Z", "Europe/Madrid", "8 June at 07:00"],
  ["2026-05-31T05:00:00Z", "Europe/Madrid", "yesterday at 07:00"],
  ["2026-05-30T05:00:00Z", "Europe/Madrid", "30 May at 07:00"],
  ["2025-12-30T06:00:00Z", "Europe/Madrid", "30 December 2025 at 07:00"],
])("says a date by the clocks where you are: %s in %s", (at, zone, words) => {
  vi.stubEnv("TZ", zone);

  assert.strictEqual(dateWords(at, now), words);
});

it("names a schedule's zone where yours is another", () => {
  vi.stubEnv("TZ", "Europe/Madrid");

  assert.deepStrictEqual(
    ["Europe/Madrid", "Asia/Tokyo"].map((zone) =>
      rhythmHere({ rhythm: "Every day at 09:00", zone }),
    ),
    ["Every day at 09:00", "Every day at 09:00, Asia/Tokyo time"],
  );
});

const due = { last: undefined };
const asking = { last: { kind: "you" } } as const;

it.each([
  ["Nothing is coming up", { coming: [], paused: [due], ended: [due] }],
  ["One schedule is coming up", { coming: [due], paused: [due], ended: [] }],
  ["2 schedules are coming up", { coming: [due, due], paused: [], ended: [] }],
  ["One schedule needs you", { coming: [due, due], paused: [], ended: [asking] }],
  ["2 schedules need you", { coming: [asking], paused: [asking], ended: [] }],
])("a list of schedules leads with what needs you: %s", (words, schedules) => {
  assert.strictEqual(schedulesHeadline(schedules), words);
});
