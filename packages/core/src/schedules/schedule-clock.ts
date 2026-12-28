import type { ScheduleId, ScheduleNotFound } from "@goodbots/domain/schedule";
import { Became, Run, RunId, ScheduleBusy, passed } from "@goodbots/domain/schedule";
import { Trigger } from "@goodbots/domain/turn";
import type { Stream } from "effect";
import {
  Array,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Semaphore,
  SubscriptionRef,
} from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ThreadStore } from "../threads/thread-store.ts";
import { Threads } from "../threads/threads.ts";
import { ScheduleStore } from "./schedule-store.ts";

/** Runs schedules at their dates, while its layer lives. */
export interface Interface {
  /** Runs a schedule now, beside its dates, also one that is paused. Answers once the run started. */
  readonly runNow: (scheduleId: ScheduleId) => Effect.Effect<void, ScheduleNotFound | ScheduleBusy>;
  /** How many times dates came to something since the layer started: now, then again after each time. */
  readonly follow: Stream.Stream<number>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/core/ScheduleClock",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ScheduleStore.Service;
    const threadStore = yield* ThreadStore.Service;
    const threads = yield* Threads.Service;
    const random = yield* SecureRandom;

    const count = yield* SubscriptionRef.make(0);
    const counted = SubscriptionRef.update(count, (n) => n + 1);

    // A pass and Run now go one at a time: each sees the runs the other stored.
    const inTurn = yield* Semaphore.make(1);

    const idOfRun = Effect.map(random.uuidV7(), RunId.fromUuid);

    /** The schedules with a run that hasn't ended: about to start, at work, or waiting on you. */
    const busy = Effect.gen(function* () {
      const starting = Array.map(yield* store.starting, ({ scheduleId }) => scheduleId);

      const going = yield* Effect.forEach(
        // Your own message in a run's thread holds no date up.
        Array.filter(yield* threadStore.unfinished, ({ trigger }) =>
          Trigger.guards.Schedule(trigger),
        ),
        ({ threadId }) =>
          Effect.map(Effect.orDie(threadStore.get(threadId)), ({ scheduleId }) => scheduleId),
      );

      return new Set([...starting, ...going]);
    });

    /** Starts every run that is stored and hasn't started, those a stop left behind too. */
    const startAll = Effect.gen(function* () {
      yield* Effect.forEach(yield* store.starting, (run) =>
        Effect.gen(function* () {
          const schedule = yield* Effect.orDie(store.get(run.scheduleId));

          const became = yield* threads.startRun(schedule, run).pipe(
            Effect.map(({ id }) => Became.cases.Started.make({ threadId: id })),
            Effect.catchTag("AgentNotFound", () =>
              Effect.succeed(Became.cases.AgentMissing.make({})),
            ),
          );

          yield* store.became(run.id, became);
          yield* counted;
        }).pipe(
          // One that breaks holds up no other, and is tried again at the next pass.
          Effect.catchCause((cause) =>
            Effect.logError("A schedule's run didn't start", cause).pipe(
              Effect.annotateLogs({ runId: run.id }),
            ),
          ),
        ),
      );
    });

    /** Stores what the dates up to now come to, before anything starts, so a stop can't run a date twice. */
    const settleAll = Effect.gen(function* () {
      const now = yield* DateTime.now;
      const due = yield* store.due(now);

      if (!Array.isReadonlyArrayNonEmpty(due)) {
        return;
      }

      const going = yield* busy;

      yield* Effect.forEach(due, (schedule) =>
        Option.match(passed(schedule, now, going.has(schedule.id)), {
          onNone: () => Effect.void,
          onSome: ({ runs, next }) =>
            Effect.gen(function* () {
              const stored = yield* Effect.forEach(runs, (run) =>
                Effect.map(idOfRun, (id) =>
                  Run.make({ ...run, id, scheduleId: schedule.id, by: "clock" }),
                ),
              );

              yield* store.settle(schedule, stored, next);
              yield* counted;
            }),
        }),
      );
    });

    const pass = Effect.andThen(settleAll, startAll).pipe(
      Effect.catchCause((cause) => Effect.logError("The schedules' clock broke", cause)),
      (effect) => inTurn.withPermit(effect),
      Effect.withSpan("ScheduleClock.pass"),
    );

    // A look at the clock every ten seconds, not one long wait: a machine that slept would wake late from it.
    yield* Effect.forkScoped(Effect.forever(Effect.andThen(pass, Effect.sleep("10 seconds"))));

    const runNow = Effect.fn("ScheduleClock.runNow")(
      function* (scheduleId: ScheduleId) {
        yield* store.get(scheduleId);

        if ((yield* busy).has(scheduleId)) {
          return yield* new ScheduleBusy({ scheduleId });
        }

        yield* store.addRun(
          Run.make({
            id: yield* idOfRun,
            scheduleId,
            dueAt: yield* DateTime.now,
            by: "you",
            became: Became.cases.Due.make({}),
          }),
        );

        yield* startAll;
      },
      (effect) => inTurn.withPermit(effect),
    );

    return Service.of({ runNow, follow: SubscriptionRef.changes(count) });
  }),
);

export * as ScheduleClock from "./schedule-clock.ts";
