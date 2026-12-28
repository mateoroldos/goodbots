import { assert, it } from "@effect/vitest";
import { Array, DateTime, Option, Schema } from "effect";
import { AgentId } from "./agent.ts";
import type { Rhythm } from "./schedule.ts";
import {
  Became,
  LocalDate,
  Monthly,
  Once,
  Schedule,
  ScheduleId,
  Weekly,
  nextDate,
  onceAt,
  passed,
} from "./schedule.ts";

const utc = (text: string) => DateTime.toUtc(DateTime.makeUnsafe(text));

/** Zones whose clocks change on different nights, by an hour or by half of one, and one whose never do. */
const Zone = Schema.Literals(["Europe/Madrid", "America/New_York", "Australia/Lord_Howe", "UTC"]);

const inZone = (zone: typeof Zone.Type) => DateTime.zoneMakeNamedUnsafe(zone);

const daily = (...times: Array.NonEmptyArray<string>) =>
  Weekly.make({
    days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    times,
  });

const scheduled = (when: Rhythm, zone: typeof Zone.Type, dueAt: DateTime.Utc) =>
  Schedule.make({
    id: ScheduleId.fromUuid("0193b2c4-5d6e-7f80-9a1b-000000000001"),
    agentId: AgentId.make("randal"),
    title: "Morning check",
    ask: "Check my trip.",
    when,
    zone: inZone(zone),
    dueAt,
    createdAt: utc("2026-01-01T00:00:00Z"),
  });

/** The first `count` dates after `after`, as text. */
const dates = (when: Rhythm, zone: typeof Zone.Type, after: string, count: number) =>
  Array.map(
    Array.drop(
      Array.scan(Array.range(1, count), utc(after), (date) =>
        Option.getOrThrow(nextDate({ when, zone: inZone(zone) }, date)),
      ),
      1,
    ),
    DateTime.formatIso,
  );

it("keeps to the days and times of its zone's clocks, whatever they do", () => {
  const weekend = Weekly.make({ days: ["saturday", "sunday"], times: ["18:30", "07:00"] });

  // Each time runs on its own: never at 07:30 or 18:00. Madrid goes to summer time on 29 March 2026, a Sunday.
  assert.deepStrictEqual(dates(weekend, "Europe/Madrid", "2026-03-27T12:00:00Z", 5), [
    "2026-03-28T06:00:00.000Z",
    "2026-03-28T17:30:00.000Z",
    "2026-03-29T05:00:00.000Z",
    "2026-03-29T16:30:00.000Z",
    "2026-04-04T05:00:00.000Z",
  ]);

  // 02:30 isn't on the clock that night: it runs at 03:30.
  assert.deepStrictEqual(dates(daily("02:30"), "Europe/Madrid", "2026-03-28T12:00:00Z", 2), [
    "2026-03-29T01:30:00.000Z",
    "2026-03-30T00:30:00.000Z",
  ]);

  // 02:30 comes twice on 25 October: it runs the first time only.
  assert.deepStrictEqual(dates(daily("02:30"), "Europe/Madrid", "2026-10-24T12:00:00Z", 2), [
    "2026-10-25T00:30:00.000Z",
    "2026-10-26T01:30:00.000Z",
  ]);
});

it("runs on the last day of a month without its day, once if several of its days fall there", () => {
  const ends = Monthly.make({ monthDays: [30, 31, 1], times: ["09:00"] });

  assert.deepStrictEqual(dates(ends, "Europe/Madrid", "2027-01-31T07:00:00Z", 6), [
    "2027-01-31T08:00:00.000Z",
    "2027-02-01T08:00:00.000Z",
    "2027-02-28T08:00:00.000Z",
    "2027-03-01T08:00:00.000Z",
    "2027-03-30T07:00:00.000Z",
    "2027-03-31T07:00:00.000Z",
  ]);

  // In Madrid it is 1 January already.
  assert.deepStrictEqual(
    dates(
      Monthly.make({ monthDays: [1], times: ["00:15"] }),
      "Europe/Madrid",
      "2026-12-31T23:10:00Z",
      2,
    ),
    ["2026-12-31T23:15:00.000Z", "2027-01-31T23:15:00.000Z"],
  );
});

/** What `passed` gives, as text. */
const said = (
  schedule: Schedule,
  now: string,
  { isBusy = false }: { readonly isBusy?: boolean } = {},
) =>
  Option.map(passed(schedule, utc(now), isBusy), ({ runs, next }) => ({
    runs: Array.map(runs, ({ dueAt, became }) => [
      DateTime.formatIso(dueAt),
      Became.match(became, {
        Due: () => "due",
        Started: () => "started",
        Skipped: () => "skipped",
        Missed: ({ until }) => `missed until ${DateTime.formatIso(until)}`,
        AgentMissing: () => "agent missing",
      }),
    ]),
    next: Option.getOrNull(Option.map(next, DateTime.formatIso)),
  }));

const atSeven = scheduled(daily("07:00"), "UTC", utc("2026-06-01T07:00:00Z"));

it("runs a date once it comes, and skips it while the run before is going", () => {
  assert.deepStrictEqual(said(atSeven, "2026-06-01T06:59:59Z"), Option.none());

  assert.deepStrictEqual(
    said(atSeven, "2026-06-01T07:00:08Z"),
    Option.some({ runs: [["2026-06-01T07:00:00.000Z", "due"]], next: "2026-06-02T07:00:00.000Z" }),
  );

  assert.deepStrictEqual(
    said(atSeven, "2026-06-01T07:00:08Z", { isBusy: true }),
    Option.some({
      runs: [["2026-06-01T07:00:00.000Z", "skipped"]],
      next: "2026-06-02T07:00:00.000Z",
    }),
  );
});

it("after two weeks off, runs the last date if it is nearer than the next, and says what it missed", () => {
  assert.deepStrictEqual(
    said(atSeven, "2026-06-15T18:00:00Z"),
    Option.some({
      runs: [
        ["2026-06-01T07:00:00.000Z", "missed until 2026-06-14T07:00:00.000Z"],
        ["2026-06-15T07:00:00.000Z", "due"],
      ],
      next: "2026-06-16T07:00:00.000Z",
    }),
  );

  assert.deepStrictEqual(
    said(atSeven, "2026-06-15T23:00:00Z"),
    Option.some({
      runs: [["2026-06-01T07:00:00.000Z", "missed until 2026-06-15T07:00:00.000Z"]],
      next: "2026-06-16T07:00:00.000Z",
    }),
  );
});

const flight = Once.make({ date: "2026-06-01", time: "07:00" });

it("runs an only date however late, once nothing is going, and has none after it", () => {
  const once = scheduled(flight, "UTC", utc("2026-06-01T07:00:00Z"));

  assert.deepStrictEqual(said(once, "2026-06-01T06:59:59Z"), Option.none());
  assert.deepStrictEqual(said(once, "2026-06-15T18:00:00Z", { isBusy: true }), Option.none());

  assert.deepStrictEqual(
    said(once, "2026-06-15T18:00:00Z"),
    Option.some({ runs: [["2026-06-01T07:00:00.000Z", "due"]], next: null }),
  );
});

it("runs once for all the dates a wait apart that passed, and keeps no row for the others", () => {
  const every = scheduled({ everyMinutes: 5 }, "UTC", utc("2026-06-01T07:00:00Z"));

  assert.deepStrictEqual(
    said(every, "2026-06-01T07:00:08Z"),
    Option.some({ runs: [["2026-06-01T07:00:00.000Z", "due"]], next: "2026-06-01T07:05:00.000Z" }),
  );
  assert.deepStrictEqual(
    said(every, "2026-06-03T12:01:00Z"),
    Option.some({ runs: [["2026-06-01T07:00:00.000Z", "due"]], next: "2026-06-03T12:06:00.000Z" }),
  );
  assert.deepStrictEqual(
    said(every, "2026-06-01T07:00:08Z", { isBusy: true }),
    Option.some({ runs: [], next: "2026-06-01T07:05:00.000Z" }),
  );
});

it("reads an only date by its zone's clocks, whatever they do that night", () => {
  const date = (when: Once, after: string) =>
    Option.map(
      nextDate({ when, zone: inZone("Europe/Madrid") }, utc(after)),
      DateTime.formatIso,
    ).pipe(Option.getOrNull);

  assert.strictEqual(date(flight, "2026-06-01T04:59:59Z"), "2026-06-01T05:00:00.000Z");
  assert.isNull(date(flight, "2026-06-01T05:00:00Z"));

  // 02:30 isn't on the clock on 29 March: it runs at 03:30.
  assert.strictEqual(
    date({ date: "2026-03-29", time: "02:30" }, "2026-03-28T12:00:00Z"),
    "2026-03-29T01:30:00.000Z",
  );

  // On 25 October it comes twice, so twenty minutes after the first one can still be asked for.
  const again = onceAt(utc("2026-10-25T01:30:20Z"), inZone("Europe/Madrid"));

  assert.deepStrictEqual(again, { date: "2026-10-25", time: "02:30" });
  assert.strictEqual(date(again, "2026-10-24T12:00:00Z"), "2026-10-25T00:30:00.000Z");
  assert.strictEqual(date(again, "2026-10-25T01:10:20Z"), "2026-10-25T01:30:00.000Z");
});

it("takes only days the calendar has", () => {
  const isDate = Schema.is(LocalDate);

  assert.deepStrictEqual(
    Array.map(["2028-02-29", "2026-02-29", "2026-02-30", "2026-13-01", "1 June"], (text) =>
      isDate(text),
    ),
    [true, false, false, false, false],
  );
});

const minute = 60_000;

/** A year of minutes, from the first one of 2026. */
const Minutes = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 525_600 }));

const start = DateTime.toEpochMillis(utc("2026-01-01T00:00:00Z"));

const at = (minutes: number) => DateTime.toUtc(DateTime.makeUnsafe(start + minutes * minute));

it.prop(
  "whatever the days, the times and the gap, the next date is later than now, and one run at most starts, on a date that came",
  [
    Schema.Union([Weekly, Monthly]),
    Zone,
    Minutes,
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 60_000 })),
  ],
  ([when, zone, from, gap]) => {
    const dueAt = Option.getOrThrow(nextDate({ when, zone: inZone(zone) }, at(from)));
    const now = DateTime.toUtc(DateTime.makeUnsafe(DateTime.toEpochMillis(dueAt) + gap * minute));

    const { runs, next } = Option.getOrThrow(passed(scheduled(when, zone, dueAt), now, false));
    const then = Option.getOrThrow(next);

    assert.isTrue(DateTime.isGreaterThan(dueAt, at(from)));
    assert.isTrue(DateTime.isGreaterThan(then, now));
    assert.isAtMost(Array.filter(runs, ({ became }) => Became.guards.Due(became)).length, 1);
    assert.isAtLeast(runs.length, 1);

    assert.isTrue(
      Array.every(runs, (run) => DateTime.between(run.dueAt, { minimum: dueAt, maximum: now })),
    );
  },
);
