import { Array, Cron, DateTime, Option, Order, Schema, Struct } from "effect";
import { AgentId } from "./agent.ts";
import { PrefixedId } from "./id.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project.ts";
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
export const Rhythm = Schema.Struct({
  days: listOf(Weekday, 7),
  times: listOf(LocalTime, 24),
});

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

/** A rhythm as crons, one for each time: a cron of several times would also run at one's hour and another's minute. */
const cronsOf = ({ when, zone }: Pick<Plan, "when" | "zone">) =>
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

/**
 * The first date of `plan` after `after`. Across a clock change a time stays what its zone's clocks say: one that is
 * skipped runs right after the gap, and one that comes twice runs the first time.
 */
export const nextDate = (plan: Pick<Plan, "when" | "zone">, after: DateTime.Utc): DateTime.Utc =>
  Array.min(
    Array.map(cronsOf(plan), (cron) => DateTime.fromDateUnsafe(Cron.next(cron, after))),
    byTime,
  );

/** The last date of `plan` before `before`. */
const lastDate = (plan: Pick<Plan, "when" | "zone">, before: DateTime.Utc): DateTime.Utc =>
  Array.max(
    Array.map(cronsOf(plan), (cron) => DateTime.fromDateUnsafe(Cron.prev(cron, before))),
    byTime,
  );

/**
 * What the dates of `schedule` up to `now` come to, and its next one: none while no date has come. Of several dates
 * passed while goodbots was off, the last one still runs, if now is nearer to it than to the next; the others are
 * one missed run. `isBusy` is whether the run before is still going.
 */
export const passed = (schedule: Schedule, now: DateTime.Utc, isBusy: boolean) => {
  const first = schedule.dueAt;

  if (first === undefined || DateTime.isGreaterThan(first, now)) {
    return Option.none();
  }

  const next = nextDate(schedule, now);
  // Never before the first: near a clock change, a date counted back can differ from the same one counted forward.
  const last = Order.max(byTime)(first, lastDate(schedule, next));

  const isLate =
    DateTime.toEpochMillis(now) - DateTime.toEpochMillis(last) >
    DateTime.toEpochMillis(next) - DateTime.toEpochMillis(now);

  const until = isLate ? last : lastDate(schedule, last);

  const missed = DateTime.isLessThan(until, first)
    ? []
    : [{ dueAt: first, became: Became.cases.Missed.make({ until }) }];

  const latest = isLate
    ? []
    : [{ dueAt: last, became: isBusy ? Became.cases.Skipped.make({}) : Became.cases.Due.make({}) }];

  return Option.some({ runs: [...missed, ...latest], next });
};

export class ScheduleNotFound extends Schema.TaggedError<
  ScheduleNotFound,
  { readonly brand: unique symbol }
>()("ScheduleNotFound", { scheduleId: ScheduleId }, { httpApiStatus: 404 }) {}

/** Its last run is still going, so another can't start. */
export class ScheduleBusy extends Schema.TaggedError<
  ScheduleBusy,
  { readonly brand: unique symbol }
>()("ScheduleBusy", { scheduleId: ScheduleId }, { httpApiStatus: 409 }) {}
