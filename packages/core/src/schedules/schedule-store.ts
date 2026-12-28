import type { Attribution } from "@goodbots/domain/activity";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type {
  Became,
  Run,
  RunId,
  Schedule,
  ScheduleChange,
  ScheduleId,
  ScheduleNotFound,
} from "@goodbots/domain/schedule";
import type { DateTime, Effect, Option } from "effect";
import { Context } from "effect";

/** Where schedules are kept, each with its runs. */
export interface Interface {
  /** Adds a schedule, and records who did. A duplicate id is a defect. */
  readonly add: (schedule: Schedule, by: Attribution) => Effect.Effect<void, ProjectNotFound>;
  /** Stores `schedule` over the one with its id, and records who made `change` to it. The last save wins. */
  readonly save: (
    schedule: Schedule,
    change: ScheduleChange,
    by: Attribution,
  ) => Effect.Effect<void, ScheduleNotFound>;
  readonly get: (scheduleId: ScheduleId) => Effect.Effect<Schedule, ScheduleNotFound>;
  /** Every schedule, the ended ones too, oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Schedule>>;
  /** The schedules whose next date is `now` or before it. */
  readonly due: (now: DateTime.Utc) => Effect.Effect<ReadonlyArray<Schedule>>;
  /**
   * Stores what the dates of `schedule` came to and its next one, or that it ended when there is none, together: a stop in between can neither lose a date
   * nor run it twice. Stores nothing once its next date isn't the one `schedule` has: it was paused or changed since
   * it was read. A date that has a run keeps the one it has.
   */
  readonly settle: (
    schedule: Schedule,
    runs: ReadonlyArray<Run>,
    next: Option.Option<DateTime.Utc>,
  ) => Effect.Effect<void>;
  /** Adds a run you asked for, which leaves the next date as it is. */
  readonly addRun: (run: Run) => Effect.Effect<void>;
  /** Stores what became of a run. */
  readonly became: (runId: RunId, became: Became) => Effect.Effect<void>;
  /** The runs that are stored and haven't started, oldest first. */
  readonly starting: Effect.Effect<ReadonlyArray<Run>>;
  /** The latest `count` runs of a schedule, newest first. */
  readonly runs: (scheduleId: ScheduleId, count: number) => Effect.Effect<ReadonlyArray<Run>>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/core/ScheduleStore",
) {}

export * as ScheduleStore from "./schedule-store.ts";
