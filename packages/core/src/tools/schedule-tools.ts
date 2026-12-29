import { Actor } from "@goodbots/domain/activity";
import type { Origins } from "@goodbots/domain/origin";
import type { Policy } from "@goodbots/domain/rule";
import type { DatePassed, Schedule } from "@goodbots/domain/schedule";
import {
  Monthly,
  Once,
  Plan,
  Rhythm,
  ScheduleId,
  ScheduleNotFound,
  Weekly,
  fewestMinutes,
  mostMinutes,
  onceAt,
  planOf,
} from "@goodbots/domain/schedule";
import type { Thread } from "@goodbots/domain/thread";
import type { TurnId } from "@goodbots/domain/turn";
import { keyOf, urlsIn } from "@goodbots/domain/web";
import { Array, DateTime, Effect, Option, Schema, Struct } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { Schedules } from "../schedules/schedules.ts";
import { ThreadStore } from "../threads/thread-store.ts";
import { Held } from "../web/held.ts";
import { OutsideOrigins } from "./origins.ts";
import { OutsideText } from "./outside-text.ts";
import { ToolRules } from "./tool-rules.ts";

/** Why a schedule wasn't kept as asked. */
export class ScheduleRefused extends Schema.TaggedError<
  ScheduleRefused,
  { readonly brand: unique symbol }
>()("ScheduleRefused", {
  reason: Schema.Literals(["zone", "address", "ended", "past", "often"]),
  /** One sentence for the model: what happened and what to do. */
  detail: Schema.String,
}) {}

const title = Plan.fields.title.annotate({
  description: "A few words that name the work, such as Morning trip check.",
});

const ask = Plan.fields.ask.annotate({
  description:
    "What you are asked at each run, in the user's words where you can. A run knows nothing of this thread and can't read its files, so it must read alone. It can hold a web address only when the user wrote it in this thread or a search gave it.",
});

/** One date said as a wait, so a model needn't work it out: a week at most. */
const InMinutes = Schema.Struct({
  inMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: mostMinutes })),
});

/** A wait between runs. One that is too short is refused in words, as a model told only the least would take it unsaid. */
const EveryMinutes = Schema.Struct({
  everyMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: mostMinutes })),
});

/** When, as a model gives it. */
export const When = Schema.Union([
  Weekly.annotate({
    description:
      "Every week at those days and times, until it is ended: the days, and up to 24 times of those days, as 07:00. They hold every time the user asked for, never a part of them.",
  }),
  Monthly.annotate({
    description:
      "Every month, until it is ended: the days of the month, 1 to 31, and times of those days, as 07:00. In a month without that day it runs on the month's last day, so 31 is the last day of every month.",
  }),
  Once.annotate({
    description:
      "One time only: a date as 2026-06-01 and a time as 07:00. Count a day such as tomorrow from when the user sent the message.",
  }),
  EveryMinutes.annotate({
    description:
      "Again and again, this many minutes apart, until it is ended: 60 for every hour, 120 for every 2 hours. 5 at the shortest. The first run is that many minutes from now.",
  }),
  InMinutes.annotate({
    description:
      "One time only, this many minutes from now: for a wait such as in 20 minutes or in 2 hours.",
  }),
]);

export type When = typeof When.Type;

/** `when` as a schedule holds it. */
const rhythmOf = Effect.fnUntraced(function* (when: When, zone: DateTime.TimeZone) {
  if ("inMinutes" in when) {
    return onceAt(DateTime.add(yield* DateTime.now, { minutes: when.inMinutes }), zone);
  }

  if ("everyMinutes" in when && when.everyMinutes < fewestMinutes) {
    return yield* new ScheduleRefused({
      reason: "often",
      detail: `A schedule runs every ${fewestMinutes} minutes at the shortest, so nothing was kept. Tell the user, and offer every ${fewestMinutes} minutes instead.`,
    });
  }

  return when;
});

const zone = Schema.optionalKey(
  Schema.TimeZoneNamedFromString.pipe(
    // What a model is sent is the encoded side: `annotate` would describe the zone it is decoded to.
    Schema.annotateEncoded({
      description:
        "The time zone those times are in, as an IANA name such as Europe/Madrid. Leave it out unless the user names one.",
    }),
  ),
);

/** What a change came to. It gives none of the schedule's own words, which may have outside text behind them. */
const Kept = Schema.Struct({
  id: ScheduleId,
  zone: Schema.String,
  /** The user paused it, so it has no next date until they resume it. */
  isPaused: Schema.Boolean,
  /** Its next date in its zone. None while it is paused, and once it ended. */
  next: Schema.optionalKey(Schema.String),
});

export const AddSchedule = Tool.make("AddSchedule", {
  description:
    "Schedules work for you to do later, once or again and again: at each time, goodbots starts a new thread with you and sends you `ask`. Use it when the user asks for a reminder, or for something at another time or regular. When the user asks for something `when` can't hold, such as the first Monday of each month, add nothing and say so. Never say a schedule is added before this tool answered. Then tell the user when it runs next, and in which time zone.",
  parameters: Schema.Struct({ title, ask, when: When, zone }),
  success: Kept,
  failure: ScheduleRefused,
  failureMode: "return",
  // Each acts inside goodbots only, where you can undo it, so it runs without asking unless the agent's rules say otherwise.
}).annotate(Tool.OpenWorld, false);

export const ChangeSchedule = Tool.make("ChangeSchedule", {
  description:
    "Changes one of your schedules, by its id: give only what changes. Use it, not a second schedule, when the user wants the same work at another time or done another way. Never say one is changed before this tool answered.",
  parameters: Schema.Struct({
    id: ScheduleId,
    title: Schema.optionalKey(title),
    ask: Schema.optionalKey(ask),
    when: Schema.optionalKey(When),
    zone,
  }),
  success: Kept,
  failure: Schema.Union([ScheduleRefused, ScheduleNotFound]),
  failureMode: "return",
}).annotate(Tool.OpenWorld, false);

export const EndSchedule = Tool.make("EndSchedule", {
  description:
    "Ends one of your schedules, by its id, when the user asks for it. It doesn't run again, and the user can bring it back. Never say one is ended or removed before this tool answered.",
  parameters: Schema.Struct({ id: ScheduleId }),
  success: Kept,
  failure: ScheduleNotFound,
  failureMode: "return",
}).annotate(Tool.OpenWorld, false);

const Listed = Schema.Struct({
  ...Kept.fields,
  title: Schema.String,
  ask: Schema.String,
  when: Rhythm,
});

const AllListed = Schema.Struct({
  schedules: Schema.Array(Listed),
  /** Whether outside text may be behind the words of one. */
  readOutside: Schema.Boolean,
});

export const ListSchedules = Tool.make("ListSchedules", {
  description:
    "Lists your schedules that haven't ended, with their ids. Read them before you change or end one.",
  success: AllListed,
  failureMode: "return",
})
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Readonly, true)
  .annotate(ToolRules.RepeatsOutside, Schema.Struct({ readOutside: Schema.Literal(true) }));

/** The tools for the schedules of a thread's agent, as it may use them under `policy`. */
export const toolkit = (policy: Policy) =>
  Toolkit.make(
    ToolRules.apply(AddSchedule, policy),
    ToolRules.apply(ChangeSchedule, policy),
    ToolRules.apply(EndSchedule, policy),
    ToolRules.apply(ListSchedules, policy),
  );

const utc = DateTime.zoneMakeNamedUnsafe("UTC");

/** A time by the clocks of `zone`. */
const timeIn = (time: DateTime.Utc, zone: DateTime.TimeZone) =>
  DateTime.format(DateTime.setZone(time, zone), {
    locale: "en-GB",
    dateStyle: "full",
    timeStyle: "short",
  });

const kept = (schedule: Schedule) => ({
  id: schedule.id,
  zone: DateTime.zoneToString(schedule.zone),
  isPaused: schedule.dueAt === undefined && schedule.endedAt === undefined,
  ...(schedule.dueAt !== undefined && { next: timeIn(schedule.dueAt, schedule.zone) }),
});

/** What a thread's schedules are made with. */
export interface Scheduling {
  /** The time zone of a schedule that names none. None when goodbots can't tell yours. */
  readonly zone: Option.Option<DateTime.TimeZone.Named>;
}

/** Whether `when` is a wait, the same length by any clock. */
const isWait = (when: When) => "inMinutes" in when || "everyMinutes" in when;

/** The zone `given`, or the `usual` one. */
const zoneFrom = (given: DateTime.TimeZone.Named | undefined, usual: Scheduling["zone"]) =>
  Effect.fromOption(Option.orElse(Option.fromUndefinedOr(given), () => usual)).pipe(
    Effect.mapError(
      () =>
        new ScheduleRefused({
          reason: "zone",
          detail:
            "goodbots doesn't know the user's time zone. Ask which one they are in, then try again with it. A line such as `timezone: Europe/Madrid` in goodbots.yaml sets it for good.",
        }),
    ),
  );

/** Tells the model that the date it gave is past, and what the time is. */
const past = (zone: DateTime.TimeZone) => (_: DatePassed) =>
  Effect.flatMap(
    DateTime.now,
    (now) =>
      new ScheduleRefused({
        reason: "past",
        detail: `That date has passed, so nothing was kept. It is now ${timeIn(now, zone)}, in ${DateTime.zoneToString(zone)}. Try again with a later date, or ask the user which one they mean.`,
      }),
  );

/**
 * Runs them in `thread`, as its agent, in the turn `turnId`, which a schedule names as what changed it. An agent has
 * its own schedules only: another's run under that agent's rules.
 *
 * A run holds the addresses in its ask as if you wrote them there, so an ask takes only those this thread trusts: the
 * ones you wrote, or a search gave. A page's link would lead each run to a site of the page's choice.
 */
export const handlers = (
  { zone: usual }: Scheduling,
  held: Held.Addresses,
  thread: Thread,
  turnId: TurnId,
) =>
  Toolkit.make(AddSchedule, ChangeSchedule, EndSchedule, ListSchedules).toLayer(
    Effect.gen(function* () {
      const schedules = yield* Schedules.Service;
      const store = yield* ThreadStore.Service;
      const actor = Actor.cases.Agent.make({ agentId: thread.agentId });

      const own = Effect.fnUntraced(function* (id: ScheduleId) {
        const schedule = yield* schedules.get(id);

        return schedule.agentId === thread.agentId
          ? schedule
          : yield* new ScheduleNotFound({ scheduleId: id });
      });

      /** Fails when `text` holds an address that neither you nor a search gave, nor is in what the schedule asked `before`. */
      const checked = Effect.fnUntraced(function* (text: string, before: string) {
        const known = new Set(Array.map(urlsIn(before), keyOf));

        const strange = Array.findFirst(
          urlsIn(text),
          (url) => !known.has(keyOf(url)) && !Held.isYours(held, url),
        );

        if (Option.isSome(strange)) {
          return yield* new ScheduleRefused({
            reason: "address",
            detail: `The ask holds an address that neither the user nor a search of yours gave: ${strange.value}. Leave it out, or ask the user to send it in a message, then try again.`,
          });
        }
      });

      /** The outside text behind a schedule's words: what this thread holds, and what is behind the words that stay. */
      const originsWith = (stay: Origins | undefined) =>
        Effect.map(OutsideOrigins.ofThread(store, thread), (read) => {
          const all = Array.take(
            Array.dedupe([...(read ?? []), ...(stay ?? [])]),
            OutsideOrigins.most,
          );

          return Array.isReadonlyArrayNonEmpty(all) ? { origins: all } : {};
        });

      return {
        AddSchedule: ({ title, ask, when, zone }) =>
          Effect.gen(function* () {
            yield* checked(ask, "");

            const zoned = yield* zoneFrom(
              zone,
              isWait(when) ? Option.orElseSome(usual, () => utc) : usual,
            );

            const plan = Plan.make({
              title,
              ask,
              when: yield* rhythmOf(when, zoned),
              zone: zoned,
              ...(yield* originsWith(undefined)),
            });

            const { agentId, projectId } = thread;

            return kept(
              yield* (
                schedules
                  .add(
                    { agentId, plan, ...(projectId !== undefined && { projectId }) },
                    actor,
                    turnId,
                  )
                  // The thread's own project is there.
                  .pipe(Effect.catchTags({ ProjectNotFound: Effect.die, DatePassed: past(zoned) }))
              ),
            );
          }),
        ChangeSchedule: ({ id, when, ...given }) =>
          Effect.gen(function* () {
            const schedule = yield* own(id);

            if (schedule.endedAt !== undefined) {
              return yield* new ScheduleRefused({
                reason: "ended",
                detail:
                  "This schedule ended, so nothing changed. Add a new one, or tell the user they can bring it back on its page.",
              });
            }

            if (given.ask !== undefined) {
              yield* checked(given.ask, schedule.ask);
            }

            const writes = given.title !== undefined || given.ask !== undefined;
            const isWhole = given.title !== undefined && given.ask !== undefined;

            const zoned = given.zone ?? schedule.zone;

            const plan = Plan.make({
              ...Struct.omit(planOf(schedule), ["origins"]),
              ...given,
              ...(when !== undefined && { when: yield* rhythmOf(when, zoned) }),
              ...(writes
                ? yield* originsWith(isWhole ? undefined : schedule.origins)
                : Struct.pick(schedule, ["origins"])),
            });

            return kept(
              yield* schedules
                .change(id, plan, actor, turnId)
                .pipe(Effect.catchTag("DatePassed", past(zoned))),
            );
          }),
        EndSchedule: ({ id }) =>
          Effect.gen(function* () {
            yield* own(id);

            return kept(yield* schedules.end(id, actor, turnId));
          }),
        ListSchedules: () =>
          Effect.map(schedules.list, (all) => {
            const mine = Array.filter(
              all,
              ({ agentId, endedAt }) => agentId === thread.agentId && endedAt === undefined,
            );

            return {
              schedules: Array.map(mine, (schedule) => ({
                ...kept(schedule),
                title: OutsideText.plain(schedule.title),
                ask: OutsideText.withoutTokens(schedule.ask),
                when: schedule.when,
              })),
              readOutside: Array.some(mine, ({ origins }) => origins !== undefined),
            };
          }),
      };
    }),
  );

export * as ScheduleTools from "./schedule-tools.ts";
