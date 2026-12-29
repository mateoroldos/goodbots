import { Array, Cron, DateTime, Option, Order, Schema, Struct } from "effect";
import { AgentId } from "./agent.ts";
import { PrefixedId } from "./id.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project-id.ts";
import { ScheduleId } from "./schedule-id.ts";
import { Text } from "./text.ts";
import { ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";

export { ScheduleId } from "./schedule-id.ts";

export const RunId = PrefixedId("run", "RunId");

export type RunId = typeof RunId.Type;

/** From Sunday, as clocks count them. */
export const Weekday = Schema.Literals([
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]);

export type Weekday = typeof Weekday.Type;

/** A time of day as `07:00`, in the schedule's zone. */
export const LocalTime = Schema.String.check(
  Schema.isPattern(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { expected: "a time as 07:00, up to 23:59" }),
);

/**
 * One to `most` of `item`. Not a `NonEmptyArray`, which a strict provider is sent as an object with the keys `0` and
 * `__rest__`: this one is a plain list to every model.
 */
const listOf = <Item extends Schema.Constraint>(item: Item, most: number) =>
  Schema.Array(item)
    .check(Schema.isBetweenLength(1, most))
    .pipe(Schema.refine(Array.isReadonlyArrayNonEmpty));

/** The days of the week and the times of those days a schedule runs at: 24 at most, as each run costs. */
export const Weekly = Schema.Struct({
  days: listOf(Weekday, 7),
  times: listOf(LocalTime, 24),
});

export type Weekly = typeof Weekly.Type;

/**
 * The days of the month and the times of those days a schedule runs at. In a month without one of its days it runs on
 * the last, so 31 is the last day of any month.
 */
export const Monthly = Schema.Struct({
  monthDays: listOf(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 })), 31),
  times: listOf(LocalTime, 24),
});

export type Monthly = typeof Monthly.Type;

/** A day as `2026-06-01`, in the schedule's zone. */
export const LocalDate = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/, { expected: "a date as 2026-06-01" }),
  Schema.makeFilter((text) =>
    // A date no calendar has, such as 30 February, is another one or none once read.
    Option.exists(DateTime.make(text), (date) => DateTime.formatIsoDateUtc(date) === text)
      ? undefined
      : "a day the calendar has",
  ),
);

/** One date. The schedule ends by itself once it ran. */
export const Once = Schema.Struct({ date: LocalDate, time: LocalTime });

export type Once = typeof Once.Type;

/** The fewest minutes between two runs, as each one costs. */
export const fewestMinutes = 5;

/** The most minutes between two runs: a week. */
export const mostMinutes = 10_080;

/** Again and again, a wait apart. */
export const Every = Schema.Struct({
  everyMinutes: Schema.Int.check(
    Schema.isBetween({ minimum: fewestMinutes, maximum: mostMinutes }),
  ),
});

export type Every = typeof Every.Type;

/** When a schedule runs. */
export const Rhythm = Schema.Union([Weekly, Monthly, Once, Every]);

export type Rhythm = typeof Rhythm.Type;

/** What a schedule does and when: all that a change to it can change. */
export const Plan = Schema.Struct({
  title: Text,
  /** What the agent is asked at each run. */
  ask: Text.check(Schema.isMaxLength(4000)),
  /** The outside text that may be behind the ask. */
  origins: Schema.optionalKey(Origins),
  when: Rhythm,
  /** Its own, so a new zone for the install moves no schedule. */
  zone: Schema.TimeZoneNamedFromString,
});

export type Plan = typeof Plan.Type;

/** An ended schedule has no next date. */
const endedHasNoDate = Schema.makeFilter(
  ({ dueAt, endedAt }: { readonly dueAt?: DateTime.Utc; readonly endedAt?: DateTime.Utc }) =>
    dueAt === undefined || endedAt === undefined
      ? undefined
      : "An ended schedule has no next date.",
);

/** Work an agent picks up again at a next date. Each run is a thread of its own. */
export const Schedule = Schema.Struct({
  id: ScheduleId,
  agentId: AgentId,
  projectId: Schema.optionalKey(ProjectId),
  ...Plan.fields,
  /**
   * The turn whose agent changed it last, and what it was before that turn: without `to`, the turn added it. Absent
   * once you change it yourself: nothing of the turn's is left to undo.
   */
  undo: Schema.optionalKey(
    Schema.Struct({
      turnId: TurnId,
      to: Schema.optionalKey(Schema.Struct({ plan: Plan, isPaused: Schema.Boolean })),
    }),
  ),
  /** The next date. Absent while it is paused, and once it ended. */
  dueAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
  endedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
  createdAt: Schema.DateTimeUtcFromString,
}).check(endedHasNoDate);

export type Schedule = typeof Schedule.Type;

/** What a schedule does and when, by itself. */
export const planOf = (schedule: Schedule): Plan =>
  Struct.pick(schedule, ["title", "ask", "origins", "when", "zone"]);

/** What was done to a schedule itself. */
export const ScheduleChange = Schema.Literals([
  "added",
  "changed",
  /** Given back what it was before a turn changed it. */
  "undone",
  "paused",
  "resumed",
  "ended",
  "broughtBack",
]);

export type ScheduleChange = typeof ScheduleChange.Type;

/** What became of a date. How a started run went is in its thread, and stored nowhere else. */
export const Became = Schema.TaggedUnion({
  /** It is about to start. */
  Due: {},
  Started: { threadId: ThreadId },
  /** The run before it was still going. */
  Skipped: {},
  /** goodbots was off, or the machine asleep, at this date and each one up to `until`. */
  Missed: { until: Schema.DateTimeUtcFromString },
  /** Its agent had no file goodbots could read. */
  AgentMissing: {},
});

export type Became = typeof Became.Type;

/** One date of a schedule, or a run you asked for, and what became of it. A schedule has one run at most for a date. */
export const Run = Schema.Struct({
  id: RunId,
  scheduleId: ScheduleId,
  dueAt: Schema.DateTimeUtcFromString,
  by: Schema.Literals(["clock", "you"]),
  became: Became,
});

export type Run = typeof Run.Type;

const byTime: Order.Order<DateTime.Utc> = DateTime.Order;

/** The minute `date` falls in, by the clocks of `zone`. */
export const onceAt = (date: DateTime.Utc, zone: DateTime.TimeZone): Once => {
  const text = DateTime.formatIsoOffset(DateTime.setZone(date, zone));

  return Once.make({ date: text.slice(0, 10), time: text.slice(11, 16) });
};

/** When the clocks of `zone` say `time` on `date`: right after the gap when that night skips it. */
const localTime = (
  date: string,
  time: string,
  zone: DateTime.TimeZone,
  disambiguation: DateTime.Disambiguation = "compatible",
) =>
  DateTime.toUtc(
    DateTime.makeZonedUnsafe(`${date}T${time}:00Z`, {
      timeZone: zone,
      adjustForTimeZone: true,
      disambiguation,
    }),
  );

/** The one date of `when` in `zone`, if it is after `after`. */
const onceAfter = ({ date, time }: Once, zone: DateTime.TimeZone, after: DateTime.Utc) =>
  Array.findFirst(
    // A time that comes twice that night can still come once the first is past.
    Array.map(["compatible", "later"] as const, (which) => localTime(date, time, zone, which)),
    DateTime.isGreaterThan(after),
  );

/** The dates of `when` in the month `date` is in by the clocks of `zone`, or in one `months` away. */
const datesInMonth = (
  when: Monthly,
  zone: DateTime.TimeZone,
  date: DateTime.Utc,
  months: number,
) => {
  const today = DateTime.makeUnsafe(onceAt(date, zone).date);
  const first = DateTime.add(DateTime.startOf(today, "month"), { months });
  const last = DateTime.getPartUtc(DateTime.endOf(first, "month"), "day");

  return Array.flatMap(when.monthDays, (day) => {
    const on = DateTime.formatIsoDateUtc(DateTime.add(first, { days: Math.min(day, last) - 1 }));

    return Array.map(when.times, (time) => localTime(on, time, zone));
  });
};

/** A plan by days and times, whose dates never end. */
interface Repeating extends Pick<Plan, "zone"> {
  readonly when: Weekly | Monthly;
}

/** A rhythm as crons, one for each time: a cron of several times would also run at one's hour and another's minute. */
const cronsOf = (when: Weekly, zone: Plan["zone"]) =>
  Array.map(when.times, (time) =>
    Cron.make({
      minutes: [Number(time.slice(3))],
      hours: [Number(time.slice(0, 2))],
      days: [],
      months: [],
      weekdays: Array.map(when.days, (day) => Weekday.literals.indexOf(day)),
      tz: zone,
    }),
  );

const nextRepeat = ({ when, zone }: Repeating, after: DateTime.Utc): DateTime.Utc =>
  Array.min(
    "monthDays" in when
      ? Array.appendAll(
          datesInMonth(when, zone, after, 1),
          Array.filter(datesInMonth(when, zone, after, 0), DateTime.isGreaterThan(after)),
        )
      : Array.map(cronsOf(when, zone), (cron) => DateTime.fromDateUnsafe(Cron.next(cron, after))),
    byTime,
  );

/**
 * The first date of `plan` after `after`: none once its only date is past. Across a clock change a time stays what
 * its zone's clocks say: one that is skipped runs right after the gap, and one that comes twice runs the first time.
 */
export const nextDate = (
  { when, zone }: Pick<Plan, "when" | "zone">,
  after: DateTime.Utc,
): Option.Option<DateTime.Utc> => {
  if ("date" in when) {
    return onceAfter(when, zone, after);
  }

  return Option.some(
    "everyMinutes" in when
      ? DateTime.add(after, { minutes: when.everyMinutes })
      : nextRepeat({ when, zone }, after),
  );
};

/** Whether it ended with no date left, rather than by your hand or an agent's. */
export const hasRunOut = (schedule: Schedule) =>
  schedule.endedAt !== undefined && Option.isNone(nextDate(schedule, schedule.endedAt));

/** Whether what a turn did to it can still be taken back: not once the date that would give back is past. */
export const canUndo = ({ undo, endedAt }: Schedule, now: DateTime.Utc) =>
  undo?.to === undefined
    ? undo !== undefined && endedAt === undefined
    : undo.to.isPaused || Option.isSome(nextDate(undo.to.plan, now));

/** The last date of `plan` before `before`. */
const lastRepeat = ({ when, zone }: Repeating, before: DateTime.Utc): DateTime.Utc =>
  Array.max(
    "monthDays" in when
      ? Array.appendAll(
          datesInMonth(when, zone, before, -1),
          Array.filter(datesInMonth(when, zone, before, 0), DateTime.isLessThan(before)),
        )
      : Array.map(cronsOf(when, zone), (cron) => DateTime.fromDateUnsafe(Cron.prev(cron, before))),
    byTime,
  );

/**
 * What the dates of `schedule` up to `now` come to, and its next one, if there is one: nothing while no date has come.
 * Of several dates passed while goodbots was off, the last one still runs, if now is nearer to it than to the next;
 * the others are one missed run. `isBusy` is whether the run before is still going. An only date is never missed or
 * skipped: it runs however late, once nothing is going. Dates a wait apart are neither, as they would bury what came
 * back: one run starts, or none while another is going, and the next is a wait away.
 */
export const passed = (schedule: Schedule, now: DateTime.Utc, isBusy: boolean) => {
  const first = schedule.dueAt;

  if (first === undefined || DateTime.isGreaterThan(first, now)) {
    return Option.none();
  }

  const { when, zone } = schedule;

  if ("date" in when) {
    return isBusy
      ? Option.none()
      : Option.some({
          runs: [{ dueAt: first, became: Became.cases.Due.make({}) }],
          next: Option.none<DateTime.Utc>(),
        });
  }

  if ("everyMinutes" in when) {
    const wait = { minutes: when.everyMinutes };
    // From the date, not from now, so the seconds each look at the clock is late don't add up.
    const onTime = DateTime.add(first, wait);

    return Option.some({
      runs: isBusy ? [] : [{ dueAt: first, became: Became.cases.Due.make({}) }],
      next: Option.some(DateTime.isGreaterThan(onTime, now) ? onTime : DateTime.add(now, wait)),
    });
  }

  const plan = { when, zone };
  const next = nextRepeat(plan, now);
  // Never before the first: near a clock change, a date counted back can differ from the same one counted forward.
  const last = Order.max(byTime)(first, lastRepeat(plan, next));

  const isLate =
    DateTime.toEpochMillis(now) - DateTime.toEpochMillis(last) >
    DateTime.toEpochMillis(next) - DateTime.toEpochMillis(now);

  const until = isLate ? last : lastRepeat(plan, last);

  const missed = DateTime.isLessThan(until, first)
    ? []
    : [{ dueAt: first, became: Became.cases.Missed.make({ until }) }];

  const latest = isLate
    ? []
    : [{ dueAt: last, became: isBusy ? Became.cases.Skipped.make({}) : Became.cases.Due.make({}) }];

  return Option.some({ runs: [...missed, ...latest], next: Option.some(next) });
};

export class ScheduleNotFound extends Schema.TaggedError<
  ScheduleNotFound,
  { readonly brand: unique symbol }
>()("ScheduleNotFound", { scheduleId: ScheduleId }, { httpApiStatus: 404 }) {}

/** The only date a schedule would have is past, so it would never run. */
export class DatePassed extends Schema.TaggedError<DatePassed, { readonly brand: unique symbol }>()(
  "DatePassed",
  {},
  { httpApiStatus: 409 },
) {}

/** Its last run is still going, so another can't start. */
export class ScheduleBusy extends Schema.TaggedError<
  ScheduleBusy,
  { readonly brand: unique symbol }
>()("ScheduleBusy", { scheduleId: ScheduleId }, { httpApiStatus: 409 }) {}
