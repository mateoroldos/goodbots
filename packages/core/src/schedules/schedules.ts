import type { Actor } from "@goodbots/domain/activity";
import { ActivityId } from "@goodbots/domain/activity";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type {
  Plan,
  Run,
  ScheduleChange,
  ScheduleId,
  ScheduleNotFound,
} from "@goodbots/domain/schedule";
import {
  DatePassed,
  Schedule,
  ScheduleId as Id,
  nextDate,
  planOf,
} from "@goodbots/domain/schedule";
import type { TurnId } from "@goodbots/domain/turn";
import { Context, DateTime, Effect, Equal, Layer, Option, Struct } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ScheduleStore } from "./schedule-store.ts";

/**
 * The schedules you have, and every change to one, recorded as `actor`'s activity. `ScheduleClock` runs them. A change
 * an agent makes names its `turnId`, for the turn to show and `undo`.
 */
export interface Interface {
  /** Adds a schedule, whose next date is the first of its rhythm after now. Answers it. Fails when it has none. */
  readonly add: (
    input: Pick<Schedule, "agentId" | "projectId"> & { readonly plan: Plan },
    actor: Actor,
    turnId: TurnId,
  ) => Effect.Effect<Schedule, ProjectNotFound | DatePassed>;
  /**
   * Gives it another plan. One that is paused or ended stays so, and a date that just came still runs while its days,
   * times and zone stay. Answers it. Fails when the only date it would have is past.
   */
  readonly change: (
    scheduleId: ScheduleId,
    plan: Plan,
    actor: Actor,
    turnId: TurnId,
  ) => Effect.Effect<Schedule, ScheduleNotFound | DatePassed>;
  /**
   * Takes back all the turn `turnId` did to it: ends one it added, and makes any other what it was before the turn,
   * paused if it was. Answers it, as it is once anything else changed it. Fails when the only date it had is past.
   */
  readonly undo: (
    scheduleId: ScheduleId,
    turnId: TurnId,
    actor: Actor,
  ) => Effect.Effect<Schedule, ScheduleNotFound | DatePassed>;
  /** Takes its next date away until `resume`. A run that is going goes on. Answers it; an ended one stays ended. */
  readonly pause: (
    scheduleId: ScheduleId,
    actor: Actor,
  ) => Effect.Effect<Schedule, ScheduleNotFound>;
  /** Ends it: it stays, with its runs, and has no next date. A run that is going goes on. Answers it. */
  readonly end: (
    scheduleId: ScheduleId,
    actor: Actor,
    turnId?: TurnId,
  ) => Effect.Effect<Schedule, ScheduleNotFound>;
  /** Gives one that is paused or ended its next date after now. Answers it. Fails when its only date is past. */
  readonly resume: (
    scheduleId: ScheduleId,
    actor: Actor,
  ) => Effect.Effect<Schedule, ScheduleNotFound | DatePassed>;
  readonly get: (scheduleId: ScheduleId) => Effect.Effect<Schedule, ScheduleNotFound>;
  /** Every schedule, the ended ones too, oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Schedule>>;
  /** The latest `count` runs of a schedule, newest first. */
  readonly runs: (scheduleId: ScheduleId, count: number) => Effect.Effect<ReadonlyArray<Run>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Schedules") {}

/** The first date of `plan` after now. */
const dateOf = (plan: Pick<Plan, "when" | "zone">) =>
  Effect.flatMap(DateTime.now, (now) =>
    Option.match(nextDate(plan, now), {
      onNone: () => Effect.fail(new DatePassed()),
      onSome: Effect.succeed,
    }),
  );

/** What `undo` needs once the turn `turnId` changes `held`: a turn's later changes keep what its first one found. */
const undoFrom = (held: Schedule, turnId: TurnId): NonNullable<Schedule["undo"]> =>
  held.undo?.turnId === turnId
    ? held.undo
    : { turnId, to: { plan: planOf(held), isPaused: held.dueAt === undefined } };

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ScheduleStore.Service;
    const random = yield* SecureRandom;

    const attributed = Effect.fnUntraced(function* (actor: Actor) {
      return { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
    });

    const save = Effect.fnUntraced(function* (
      changed: Schedule,
      change: ScheduleChange,
      actor: Actor,
      undo?: Schedule["undo"],
    ) {
      const schedule = {
        ...Struct.omit(changed, ["undo"]),
        ...(undo !== undefined && { undo }),
      };

      yield* store.save(schedule, change, yield* attributed(actor));

      return schedule;
    });

    /** `schedule` with another plan, and a next date by it unless it `isPaused`. */
    const replanned = Effect.fnUntraced(function* (
      schedule: Schedule,
      plan: Plan,
      isPaused: boolean,
    ) {
      const { id, agentId, projectId, dueAt, endedAt, createdAt } = schedule;

      // The clock may not have seen a date that just came: only other days, times or a zone make a new one.
      const keepsDate = Equal.equals(
        Struct.pick(plan, ["when", "zone"]),
        Struct.pick(schedule, ["when", "zone"]),
      );

      return Schedule.make({
        id,
        agentId,
        createdAt,
        ...plan,
        ...(projectId !== undefined && { projectId }),
        ...(endedAt !== undefined && { endedAt }),
        ...(!isPaused && {
          dueAt: (keepsDate ? dueAt : undefined) ?? (yield* dateOf(plan)),
        }),
      });
    });

    const add = Effect.fn("Schedules.add")(function* (
      { plan, ...input }: Parameters<Interface["add"]>[0],
      actor: Actor,
      turnId: TurnId,
    ) {
      const now = yield* DateTime.now;

      const schedule = Schedule.make({
        ...input,
        ...plan,
        id: Id.fromUuid(yield* random.uuidV7()),
        dueAt: yield* dateOf(plan),
        createdAt: now,
        undo: { turnId },
      });

      yield* store.add(schedule, yield* attributed(actor));

      return schedule;
    });

    const change = Effect.fn("Schedules.change")(function* (
      scheduleId: ScheduleId,
      plan: Plan,
      actor: Actor,
      turnId: TurnId,
    ) {
      const held = yield* store.get(scheduleId);

      // A paused one gets no date yet, but one that is past would never let it resume.
      if (!Equal.equals(plan.when, held.when)) {
        yield* dateOf(plan);
      }

      return yield* save(
        yield* replanned(held, plan, held.dueAt === undefined),
        "changed",
        actor,
        undoFrom(held, turnId),
      );
    });

    const pause = Effect.fn("Schedules.pause")(function* (scheduleId: ScheduleId, actor: Actor) {
      const held = yield* store.get(scheduleId);

      return held.dueAt === undefined
        ? held
        : yield* save(Struct.omit(held, ["dueAt"]), "paused", actor);
    });

    const end = Effect.fn("Schedules.end")(function* (
      scheduleId: ScheduleId,
      actor: Actor,
      turnId?: TurnId,
    ) {
      const held = yield* store.get(scheduleId);
      const undo = turnId && undoFrom(held, turnId);

      return held.endedAt !== undefined
        ? held
        : yield* save(
            { ...Struct.omit(held, ["dueAt"]), endedAt: yield* DateTime.now },
            "ended",
            actor,
            // One the same turn added is as if it never was.
            undo?.to && undo,
          );
    });

    const resume = Effect.fn("Schedules.resume")(function* (scheduleId: ScheduleId, actor: Actor) {
      const held = yield* store.get(scheduleId);

      return held.dueAt !== undefined
        ? held
        : yield* save(
            { ...Struct.omit(held, ["endedAt"]), dueAt: yield* dateOf(held) },
            held.endedAt === undefined ? "resumed" : "broughtBack",
            actor,
          );
    });

    const undo = Effect.fn("Schedules.undo")(function* (
      scheduleId: ScheduleId,
      turnId: TurnId,
      actor: Actor,
    ) {
      const held = yield* store.get(scheduleId);

      if (held.undo?.turnId !== turnId) {
        return held;
      }

      if (held.undo.to === undefined) {
        return yield* end(scheduleId, actor);
      }

      const { plan, isPaused } = held.undo.to;

      return yield* save(
        yield* replanned(Struct.omit(held, ["endedAt"]), plan, isPaused),
        "undone",
        actor,
      );
    });

    return Service.of({
      add,
      change,
      undo,
      pause,
      end,
      resume,
      get: store.get,
      list: store.list,
      runs: store.runs,
    });
  }),
);

export * as Schedules from "./schedules.ts";
