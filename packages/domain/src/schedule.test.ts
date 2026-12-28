import { assert, it } from "@effect/vitest";
import { Array, DateTime, Option, Schema } from "effect";
import { AgentId } from "./agent.ts";
import { Became, Rhythm, Schedule, ScheduleId, nextDate, passed } from "./schedule.ts";

const utc = (text: string) => DateTime.toUtc(DateTime.makeUnsafe(text));

/** Zones whose clocks change on different nights, by an hour or by half of one, and one whose never do. */
const Zone = Schema.Literals(["Europe/Madrid", "America/New_York", "Australia/Lord_Howe", "UTC"]);

const inZone = (zone: typeof Zone.Type) => DateTime.zoneMakeNamedUnsafe(zone);

const daily = (...times: Array.NonEmptyArray<string>) =>
  Rhythm.make({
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
        nextDate({ when, zone: inZone(zone) }, date),
      ),
      1,
    ),
    DateTime.formatIso,
  );

it("keeps to the days and times of its zone's clocks, whatever they do", () => {
  const weekend = Rhythm.make({ days: ["saturday", "sunday"], times: ["18:30", "07:00"] });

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
    next: DateTime.formatIso(next),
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

const minute = 60_000;

/** A year of minutes, from the first one of 2026. */
const Minutes = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 525_600 }));

const start = DateTime.toEpochMillis(utc("2026-01-01T00:00:00Z"));

const at = (minutes: number) => DateTime.toUtc(DateTime.makeUnsafe(start + minutes * minute));

it.prop(
  "whatever the rhythm and the gap, the next date is later than now, and one run at most starts, on a date that came",
  [Rhythm, Zone, Minutes, Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 60_000 }))],
  ([when, zone, from, gap]) => {
    const dueAt = nextDate({ when, zone: inZone(zone) }, at(from));
    const now = DateTime.toUtc(DateTime.makeUnsafe(DateTime.toEpochMillis(dueAt) + gap * minute));

    const { runs, next } = Option.getOrThrow(passed(scheduled(when, zone, dueAt), now, false));

    assert.isTrue(DateTime.isGreaterThan(dueAt, at(from)));
    assert.isTrue(DateTime.isGreaterThan(next, now));
    assert.isAtMost(Array.filter(runs, ({ became }) => Became.guards.Due(became)).length, 1);
    assert.isAtLeast(runs.length, 1);

    assert.isTrue(
      Array.every(runs, (run) => DateTime.between(run.dueAt, { minimum: dueAt, maximum: now })),
    );
  },
);
