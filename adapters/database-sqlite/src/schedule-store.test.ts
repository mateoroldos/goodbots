import { assert, it } from "@effect/vitest";
import { ScheduleStore } from "@goodbots/core/schedule-store";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { Origin } from "@goodbots/domain/origin";
import { Became, Run, RunId, Schedule, ScheduleId } from "@goodbots/domain/schedule";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { DateTime, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { SqliteDatabase } from "./database.ts";
import { noon, randal, uuid } from "./test-fixtures.ts";

const database = SqliteDatabase.layer({ filename: ":memory:" });

const byYou = (n: number) => ({
  activityId: ActivityId.fromUuid(uuid(n)),
  actor: Actor.cases.You.make({}),
});

const plan = {
  title: "Morning check",
  ask: "Check my trip.",
  when: { days: ["monday"], times: ["07:00"] },
  zone: DateTime.zoneMakeNamedUnsafe("Europe/Madrid"),
} as const;

const schedule = Schedule.make({
  id: ScheduleId.fromUuid(uuid(1)),
  agentId: randal.id,
  ...plan,
  dueAt: noon,
  createdAt: noon,
});

const { dueAt: _, ...undated } = schedule;

const tomorrow = DateTime.add(noon, { days: 1 });

const run = (n: number, dueAt = noon) =>
  Run.make({
    id: RunId.fromUuid(uuid(n)),
    scheduleId: schedule.id,
    dueAt,
    by: "clock",
    became: Became.cases.Due.make({}),
  });

it.effect(
  "gives a date one run, however often it is settled, and moves the next date with it",
  () =>
    Effect.gen(function* () {
      const store = yield* ScheduleStore.Service;

      yield* store.add(schedule, byYou(1));

      assert.deepStrictEqual(yield* store.due(noon), [schedule]);

      yield* store.settle(schedule, [run(1)], Option.some(tomorrow));
      // Its next date put back, as a change read before the first settle does.
      yield* store.save(schedule, "changed", byYou(2));
      yield* store.settle(schedule, [run(2)], Option.some(tomorrow));

      assert.deepStrictEqual(yield* store.runs(schedule.id, 10), [run(1)]);
      assert.deepStrictEqual(yield* store.starting, [run(1)]);
      assert.deepStrictEqual(yield* store.due(noon), []);
      assert.deepStrictEqual(yield* store.due(tomorrow), [{ ...schedule, dueAt: tomorrow }]);

      const started = Became.cases.Started.make({ threadId: ThreadId.fromUuid(uuid(1)) });

      yield* store.became(run(1).id, started);

      assert.deepStrictEqual(yield* store.starting, []);
      assert.deepStrictEqual(yield* store.runs(schedule.id, 10), [{ ...run(1), became: started }]);
    }).pipe(Effect.provide(database)),
);

it.effect("ends a schedule with its last run, when it has no next date", () =>
  Effect.gen(function* () {
    const store = yield* ScheduleStore.Service;

    yield* TestClock.setTime(DateTime.toEpochMillis(tomorrow));
    yield* store.add(schedule, byYou(1));
    yield* store.settle(schedule, [run(1)], Option.none());

    assert.deepStrictEqual(yield* store.get(schedule.id), { ...undated, endedAt: tomorrow });
    assert.deepStrictEqual(yield* store.starting, [run(1)]);
  }).pipe(Effect.provide(database)),
);

it.effect("settles nothing for a schedule paused since it was read", () =>
  Effect.gen(function* () {
    const store = yield* ScheduleStore.Service;
    const paused = Schedule.make(undated);

    yield* store.add(schedule, byYou(1));
    yield* store.save(paused, "paused", byYou(2));
    yield* store.settle(schedule, [run(1)], Option.some(tomorrow));

    assert.deepStrictEqual(yield* store.get(schedule.id), paused);
    assert.deepStrictEqual(yield* store.runs(schedule.id, 10), []);
  }).pipe(Effect.provide(database)),
);

it.effect("keeps a schedule as saved, without what a save leaves out", () =>
  Effect.gen(function* () {
    const store = yield* ScheduleStore.Service;

    const changed = Schedule.make({
      ...schedule,
      ask: "Check my trip and the weather.",
      origins: [Origin.cases.Tool.make({ name: "WebSearch" })],
      undo: { turnId: TurnId.fromUuid(uuid(1)), to: { plan, isPaused: false } },
    });

    const ended = Schedule.make({ ...undated, endedAt: tomorrow });

    yield* store.add(schedule, byYou(1));
    yield* store.save(changed, "changed", byYou(2));

    assert.deepStrictEqual(yield* store.get(schedule.id), changed);

    yield* store.save(ended, "ended", byYou(3));

    assert.deepStrictEqual(yield* store.get(schedule.id), ended);
    assert.deepStrictEqual(yield* store.due(tomorrow), []);
  }).pipe(Effect.provide(database)),
);
