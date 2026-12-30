import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Projects } from "@goodbots/core/projects";
import { ScheduleClock } from "@goodbots/core/schedule-clock";
import { Schedules } from "@goodbots/core/schedules";
import { Threads } from "@goodbots/core/threads";
import { Actor } from "@goodbots/domain/activity";
import type { DatePassed, Run, Schedule, ScheduleNotFound } from "@goodbots/domain/schedule";
import { Became, ScheduleId, canUndo, hasRunOut, nextDate } from "@goodbots/domain/schedule";
import type { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { error } from "@sveltejs/kit";
import { Array, DateTime, Effect, Match, Option, Schema } from "effect";
import { agentName } from "#lib/agents/agent-name.ts";
import { scheduleOutside } from "#lib/outside/outside-view.ts";
import type { Outcome } from "#lib/schedules/run-outcome.ts";
import { outcomeOf } from "#lib/schedules/run-outcome.ts";
import { rhythmWords } from "#lib/schedules/schedule-words.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** One run of a schedule, as the page shows it. */
export interface RunView extends Outcome {
  readonly id: string;
  /** The date it was for. */
  readonly at: string;
  readonly isYours: boolean;
  readonly threadId: ThreadId | undefined;
}

/** A schedule, as the pages show it. */
export interface ScheduleView {
  readonly id: ScheduleId;
  readonly title: string;
  readonly agent: { readonly id: string; readonly name: string };
  readonly project: { readonly id: string; readonly title: string } | undefined;
  /** When it runs, in words. */
  readonly rhythm: string;
  /** The zone whose clocks it goes by: none when it runs a wait apart. */
  readonly zone: string | undefined;
  /** Its next date: none while it is paused, and once it ended. */
  readonly nextAt: string | undefined;
  readonly endedAt: string | undefined;
  /** Whether it has a date left to resume for, once it is paused or ended. */
  readonly canResume: boolean;
}

/** A schedule with its last run, as a list shows it. */
export type ListedSchedule = ScheduleView & { readonly last: RunView | undefined };

/** Schedules by how they stand. */
export interface ListedSchedules {
  readonly coming: ReadonlyArray<ListedSchedule>;
  readonly paused: ReadonlyArray<ListedSchedule>;
  readonly ended: ReadonlyArray<ListedSchedule>;
}

const runView = (run: Run) =>
  Effect.gen(function* () {
    const threadId = Became.guards.Started(run.became) ? run.became.threadId : undefined;

    const conversation =
      threadId === undefined
        ? undefined
        : yield* Threads.Service.use((threads) => threads.conversation(threadId)).pipe(
            Effect.orElseSucceed(() => undefined),
          );

    return {
      ...outcomeOf(run, conversation),
      id: run.id,
      at: DateTime.formatIso(run.dueAt),
      isYours: run.by === "you",
      threadId,
    } satisfies RunView;
  });

/** Gives each schedule as the pages show it. */
const viewing = Effect.gen(function* () {
  const agents = yield* Agents.Service.use((agents) => agents.list);
  const projects = yield* Projects.Service.use((projects) => projects.list);
  const now = yield* DateTime.now;

  return ({ id, title, agentId, projectId, when, zone, dueAt, endedAt }: Schedule) => {
    const project = projects.find((one) => one.id === projectId);

    return {
      id,
      title: readable(title),
      agent: { id: agentId, name: agentName(agents, agentId) },
      project: project && { id: project.id, title: readable(project.title) },
      rhythm: rhythmWords(when),
      zone: "everyMinutes" in when ? undefined : DateTime.zoneToString(zone),
      nextAt: dueAt && DateTime.formatIso(dueAt),
      endedAt: endedAt && DateTime.formatIso(endedAt),
      canResume: Option.isSome(nextDate({ when, zone }, now)),
    } satisfies ScheduleView;
  };
});

/** Every schedule with its last run: the next to run first, then the paused ones, then the last ended first. */
export const listSchedules = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const schedules = yield* Schedules.Service;
      const view = yield* viewing;

      const all = yield* Effect.forEach(yield* schedules.list, (schedule) =>
        Effect.gen(function* () {
          const runs = yield* schedules.runs(schedule.id, 20);
          // A date skipped while a run waits on you would hide that it waits.
          const last = runs.find(({ became }) => !Became.guards.Skipped(became)) ?? runs[0];

          return { ...view(schedule), last: last && (yield* runView(last)) };
        }),
      );

      return {
        coming: all
          .filter(({ nextAt }) => nextAt !== undefined)
          .toSorted((one, other) => ((one.nextAt ?? "") < (other.nextAt ?? "") ? -1 : 1)),
        paused: all.filter(({ nextAt, endedAt }) => nextAt === undefined && endedAt === undefined),
        ended: all
          .filter(({ endedAt }) => endedAt !== undefined)
          .toSorted((one, other) => ((one.endedAt ?? "") > (other.endedAt ?? "") ? -1 : 1)),
      } satisfies ListedSchedules;
    }),
  ),
);

/** A schedule a turn changed last, for that turn to show. */
export interface ChangedView extends ScheduleView {
  readonly turnId: TurnId;
  readonly change: "added" | "changed" | "ended";
  readonly canUndo: boolean;
}

/** What the turn in a schedule's `undo` did to it, all in all. One that ran at its only date ended by itself. */
const changeOf = (schedule: Schedule): ChangedView["change"] =>
  schedule.endedAt !== undefined && !hasRunOut(schedule)
    ? "ended"
    : schedule.undo?.to === undefined
      ? "added"
      : "changed";

/** The schedules a turn changed last, each with that turn and what it did. */
export const listChanged = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const view = yield* viewing;
      const now = yield* DateTime.now;

      return Array.flatMap(
        yield* (yield* Schedules.Service).list,
        (schedule): ReadonlyArray<ChangedView> =>
          schedule.undo === undefined
            ? []
            : [
                {
                  ...view(schedule),
                  turnId: schedule.undo.turnId,
                  change: changeOf(schedule),
                  canUndo: canUndo(schedule, now),
                },
              ],
      );
    }),
  ),
);

/** One schedule, whole, with its latest `count` runs, newest first, and whether there are older ones. */
export const getSchedule = query(
  Schema.toStandardSchemaV1(
    Schema.Struct({
      scheduleId: ScheduleId,
      count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })),
    }),
  ),
  ({ scheduleId, count }) =>
    CoreRuntime.run(
      Effect.gen(function* () {
        const schedules = yield* Schedules.Service;
        const view = yield* viewing;

        const schedule = yield* schedules.get(scheduleId);
        const runs = yield* schedules.runs(scheduleId, count + 1);
        const shown = view(schedule);

        return {
          ...shown,
          ask: readable(schedule.ask),
          outside: schedule.origins && scheduleOutside(shown.agent.name, schedule.origins),
          runs: yield* Effect.forEach(Array.take(runs, count), runView),
          hasMore: runs.length > count,
        };
      }),
      () => error(404, "This schedule doesn't exist."),
    ),
);

const gone = (_: ScheduleNotFound) => error(404, "This schedule doesn't exist any more.");

const undated = (failure: ScheduleNotFound | DatePassed) =>
  Match.valueTags(failure, {
    ScheduleNotFound: gone,
    DatePassed: () => error(409, "Its date has passed. Ask its agent for another one."),
  });

const you = Actor.cases.You.make({});

/** Takes its next date away until you resume it. */
export const pauseSchedule = command(Schema.toStandardSchemaV1(ScheduleId), (scheduleId) =>
  CoreRuntime.run(
    Schedules.Service.use((schedules) => Effect.asVoid(schedules.pause(scheduleId, you))),
    gone,
  ),
);

/** Gives it its next date again, once paused or ended. */
export const resumeSchedule = command(Schema.toStandardSchemaV1(ScheduleId), (scheduleId) =>
  CoreRuntime.run(
    Schedules.Service.use((schedules) => Effect.asVoid(schedules.resume(scheduleId, you))),
    undated,
  ),
);

/** Ends it. Its runs stay to read. */
export const endSchedule = command(Schema.toStandardSchemaV1(ScheduleId), (scheduleId) =>
  CoreRuntime.run(
    Schedules.Service.use((schedules) => Effect.asVoid(schedules.end(scheduleId, you))),
    gone,
  ),
);

/** Takes back what a turn did to it, unless it changed since. Answers it, as it is then. */
export const undoSchedule = command(
  Schema.toStandardSchemaV1(Schema.Struct({ scheduleId: ScheduleId, turnId: TurnId })),
  ({ scheduleId, turnId }) =>
    CoreRuntime.run(
      Effect.gen(function* () {
        const schedule = yield* (yield* Schedules.Service).undo(scheduleId, turnId, you);

        return (yield* viewing)(schedule);
      }),
      undated,
    ).then(async (undone) => {
      await listChanged().refresh();

      return undone;
    }),
);

/** Runs it now, beside its dates. */
export const runScheduleNow = command(Schema.toStandardSchemaV1(ScheduleId), (scheduleId) =>
  CoreRuntime.run(
    ScheduleClock.Service.use((clock) => clock.runNow(scheduleId)),
    (failure) =>
      Match.valueTags(failure, {
        ScheduleNotFound: gone,
        ScheduleBusy: () => error(409, "It is running already, or waits on you."),
      }),
  ),
);
