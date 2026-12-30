import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Approvals } from "@goodbots/core/approvals";
import { Links } from "@goodbots/core/links";
import { Tasks } from "@goodbots/core/tasks";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { ScheduleClock } from "@goodbots/core/schedule-clock";
import { ScheduleStore } from "@goodbots/core/schedule-store";
import { Schedules } from "@goodbots/core/schedules";
import { Search } from "@goodbots/core/search";
import { Steps } from "@goodbots/core/steps";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, Actor } from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import type { Schedule, ScheduleId } from "@goodbots/domain/schedule";
import { Became, DatePassed, Plan, Run, RunId, Weekly, canUndo } from "@goodbots/domain/schedule";
import { TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Effect, Layer, Option, Stream } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { noPages, randal, randalOnly, uuid } from "./fixtures.ts";
import { ScriptedModel } from "./scripted-model.ts";

/** Everything the clock needs, with the model answering `replies` in order. The clock itself starts in each test. */
const servicesWith = (replies: Parameters<typeof ScriptedModel.layer>[0]) =>
  Threads.layer.pipe(
    Layer.provide(Layer.merge(Steps.layer, Approvals.layer)),
    Layer.provideMerge(Schedules.layer),
    Layer.provide(Layer.mergeAll(Projects.layer, Links.layer, Tasks.layer, Memories.layer)),
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        randalOnly,
        ScriptedModel.layer(replies),
        Search.off,
        noPages,
        layerWebCrypto,
      ),
    ),
  );

const you = Actor.cases.You.make({});

const daily = Weekly.make({
  days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  times: ["07:00"],
});

const plan = Plan.make({
  title: "Morning check",
  ask: "Check my trip.",
  when: daily,
  zone: DateTime.zoneMakeNamedUnsafe("UTC"),
});

const evenings = Plan.make({ ...plan, when: { ...daily, times: ["19:00"] } });

const turnId = TurnId.fromUuid(uuid(1));

/** Moves the clock to a time of June 2026. The clock of schedules wakes every ten seconds on the way, so keep moves short once it runs. */
const setTo = (time: string) =>
  TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(`2026-06-${time}:00Z`)));

/** A daily schedule, at 07:00 unless `times` says others, made on 1 June a minute before. */
const added = Effect.fnUntraced(function* ({ agentId = randal.id, times = daily.times } = {}) {
  yield* setTo("01T06:59");

  return yield* (yield* Schedules.Service).add(
    { agentId, plan: { ...plan, when: { ...daily, times } } },
    you,
    turnId,
  );
});

const run = ({ dueAt, by, became }: Run) => [
  DateTime.formatIso(dueAt).slice(8, 16),
  by,
  Became.match(became, {
    Due: () => "due",
    Started: () => "started",
    Skipped: () => "skipped",
    Missed: ({ until }) => `missed until ${DateTime.formatIso(until).slice(8, 16)}`,
    AgentMissing: () => "agent missing",
  }),
];

/** Waits until the schedule has `count` runs and none is about to start, then gives them, oldest first. */
const settledRuns = Effect.fnUntraced(function* (scheduleId: ScheduleId, count: number) {
  const schedules = yield* Schedules.Service;
  const clock = yield* ScheduleClock.Service;

  const found = yield* clock.follow.pipe(
    Stream.mapEffect(() => schedules.runs(scheduleId, 10)),
    Stream.filter(
      (runs) =>
        runs.length === count && !Array.some(runs, ({ became }) => Became.guards.Due(became)),
    ),
    Stream.runHead,
  );

  return Array.reverse(Option.getOrThrow(found));
});

/** Waits until no agent is at work. */
const quiet = Effect.flatMap(Threads.Service, (threads) =>
  threads.follow.pipe(
    Stream.filter(({ working }) => working.size === 0),
    Stream.runHead,
  ),
);

/** The next date, as the runs above say one. */
const nextOf = ({ dueAt }: Schedule) => dueAt && DateTime.formatIso(dueAt).slice(8, 16);

/** A reply the model never finishes. */
const hangs = Effect.succeed({ text: "Looking", calls: [], cut: "hangs" as const });

it.effect("starts a thread at each date, and moves on to the next", () =>
  Effect.gen(function* () {
    const schedules = yield* Schedules.Service;
    const { id } = yield* added({ times: ["07:00", "07:02"] });

    yield* Effect.gen(function* () {
      yield* setTo("01T07:00");
      yield* settledRuns(id, 1);
      yield* quiet;
      yield* setTo("01T07:02");

      assert.deepStrictEqual(Array.map(yield* settledRuns(id, 2), run), [
        ["01T07:00", "clock", "started"],
        ["01T07:02", "clock", "started"],
      ]);
      assert.strictEqual(nextOf(yield* schedules.get(id)), "02T07:00");
    }).pipe(Effect.provide(ScheduleClock.layer));
  }).pipe(Effect.provide(servicesWith([Effect.succeed("Fine."), Effect.succeed("Fine.")]))),
);

it.effect("skips a date while the run before is going, and won't run now beside it", () =>
  Effect.gen(function* () {
    const { id } = yield* added();

    yield* Effect.gen(function* () {
      const clock = yield* ScheduleClock.Service;

      yield* clock.runNow(id);

      assert.strictEqual((yield* Effect.flip(clock.runNow(id)))._tag, "ScheduleBusy");

      const [startedByYou] = yield* (yield* ActivityLog.Service).latest(1);

      assert.deepStrictEqual(startedByYou?.actor, you);

      yield* setTo("01T07:00");

      assert.deepStrictEqual(Array.map(yield* settledRuns(id, 2), run), [
        ["01T06:59", "you", "started"],
        ["01T07:00", "clock", "skipped"],
      ]);
    }).pipe(Effect.provide(ScheduleClock.layer));
  }).pipe(Effect.provide(servicesWith([hangs]))),
);

it.effect("back after two weeks off, runs once and says what it missed", () =>
  Effect.gen(function* () {
    const { id } = yield* added();

    yield* setTo("15T09:00");

    assert.deepStrictEqual(
      Array.map(yield* settledRuns(id, 2).pipe(Effect.provide(ScheduleClock.layer)), run),
      [
        ["01T07:00", "clock", "missed until 14T07:00"],
        ["15T07:00", "clock", "started"],
      ],
    );
  }).pipe(Effect.provide(servicesWith([Effect.succeed("Fine.")]))),
);

it.effect("starts a run that was stored when goodbots stopped, once", () =>
  Effect.gen(function* () {
    const store = yield* ScheduleStore.Service;
    const threads = yield* Threads.Service;
    const schedule = yield* added();

    const stored = Run.make({
      id: RunId.fromUuid(uuid(1)),
      scheduleId: schedule.id,
      dueAt: yield* DateTime.now,
      by: "clock",
      became: Became.cases.Due.make({}),
    });

    yield* store.addRun(stored);
    // It stopped after the thread started, before it stored so.
    const thread = yield* threads.startRun(schedule, stored);

    const [started] = yield* settledRuns(schedule.id, 1).pipe(Effect.provide(ScheduleClock.layer));

    const entries = yield* (yield* ActivityLog.Service).latest(10);

    assert.deepStrictEqual(started?.became, Became.cases.Started.make({ threadId: thread.id }));
    assert.deepStrictEqual(
      Array.map(entries, ({ action }) => action._tag),
      ["ThreadStarted", "ScheduleChanged"],
    );
  }).pipe(Effect.provide(servicesWith([Effect.succeed("Fine.")]))),
);

it.effect("says so when its agent is gone, and keeps its dates", () =>
  Effect.gen(function* () {
    const schedules = yield* Schedules.Service;
    const { id } = yield* added({ agentId: AgentId.make("stranger") });

    yield* setTo("01T07:00");

    assert.deepStrictEqual(
      Array.map(yield* settledRuns(id, 1).pipe(Effect.provide(ScheduleClock.layer)), run),
      [["01T07:00", "clock", "agent missing"]],
    );
    assert.strictEqual(nextOf(yield* schedules.get(id)), "02T07:00");
  }).pipe(Effect.provide(servicesWith([]))),
);

it.effect("still runs a date that came just before a change to its words", () =>
  Effect.gen(function* () {
    const schedules = yield* Schedules.Service;
    const { id } = yield* added();

    yield* setTo("01T07:00");
    yield* schedules.change(id, { ...plan, title: "Trip" }, you, turnId);

    assert.deepStrictEqual(
      Array.map(yield* settledRuns(id, 1).pipe(Effect.provide(ScheduleClock.layer)), run),
      [["01T07:00", "clock", "started"]],
    );
  }).pipe(Effect.provide(servicesWith([Effect.succeed("Fine.")]))),
);

it.effect("takes back all a turn did, and nothing once anything else changed it", () =>
  Effect.gen(function* () {
    const schedules = yield* Schedules.Service;
    const later = TurnId.fromUuid(uuid(2));
    const { id } = yield* added();

    yield* schedules.change(id, evenings, you, later);
    yield* schedules.change(id, { ...evenings, title: "Evening check" }, you, later);
    yield* schedules.end(id, you, later);

    // The turn that added it isn't the last to change it.
    assert.isDefined((yield* schedules.undo(id, turnId, you)).endedAt);

    const back = yield* schedules.undo(id, later, you);

    assert.deepStrictEqual([back.title, nextOf(back)], ["Morning check", "01T07:00"]);

    yield* schedules.pause(id, you);
    yield* schedules.end(id, you, later);

    const paused = yield* schedules.undo(id, later, you);

    assert.deepStrictEqual([nextOf(paused), paused.endedAt], [undefined, undefined]);

    // It is yours since: the turn has nothing left to take back.
    yield* schedules.resume(id, you);
    assert.strictEqual(nextOf(yield* schedules.undo(id, later, you)), "01T07:00");
  }).pipe(Effect.provide(servicesWith([]))),
);

it.effect("ends a schedule when the turn that added it is undone, whatever it changed after", () =>
  Effect.gen(function* () {
    const schedules = yield* Schedules.Service;
    const { id } = yield* added();

    yield* schedules.change(id, evenings, you, turnId);

    assert.isDefined((yield* schedules.undo(id, turnId, you)).endedAt);
  }).pipe(Effect.provide(servicesWith([]))),
);

it.effect("runs an only date goodbots was off at, then ends by itself for good", () =>
  Effect.gen(function* () {
    const schedules = yield* Schedules.Service;
    const { id } = yield* added();
    const later = TurnId.fromUuid(uuid(2));
    const once = Plan.make({ ...plan, when: { date: "2026-06-01", time: "09:00" } });

    assert.strictEqual(nextOf(yield* schedules.change(id, once, you, later)), "01T09:00");

    yield* setTo("08T20:00");

    assert.deepStrictEqual(
      Array.map(yield* settledRuns(id, 1).pipe(Effect.provide(ScheduleClock.layer)), run),
      [["01T09:00", "clock", "started"]],
    );
    assert.isDefined((yield* schedules.get(id)).endedAt);

    const passed = new DatePassed();
    const input = { agentId: randal.id, plan: once };

    assert.deepStrictEqual(yield* Effect.flip(schedules.add(input, you, later)), passed);
    assert.deepStrictEqual(yield* Effect.flip(schedules.resume(id, you)), passed);

    // The weekly plan it had before still has dates.
    assert.isTrue(canUndo(yield* schedules.get(id), yield* DateTime.now));
    assert.strictEqual(nextOf(yield* schedules.undo(id, later, you)), "09T07:00");

    // A paused one is told as well, or it could never resume.
    yield* schedules.pause(id, you);
    assert.deepStrictEqual(yield* Effect.flip(schedules.change(id, once, you, later)), passed);
  }).pipe(Effect.provide(servicesWith([Effect.succeed("Fine.")]))),
);

it.effect("changes, pauses, ends and brings back, each with its next date", () =>
  Effect.gen(function* () {
    const schedules = yield* Schedules.Service;
    const { id } = yield* added();

    assert.strictEqual(nextOf(yield* schedules.change(id, evenings, you, turnId)), "01T19:00");
    assert.isUndefined(nextOf(yield* schedules.pause(id, you)));
    // One that is paused stays so through a change.
    assert.isUndefined(nextOf(yield* schedules.change(id, evenings, you, turnId)));
    assert.isDefined((yield* schedules.end(id, you)).endedAt);

    yield* setTo("08T20:00");

    const back = yield* schedules.resume(id, you);

    assert.deepStrictEqual([nextOf(back), back.endedAt], ["09T19:00", undefined]);

    const entries = yield* (yield* ActivityLog.Service).latest(10);

    assert.deepStrictEqual(
      Array.map(entries, ({ action }) =>
        Action.guards.ScheduleChanged(action) ? action.change : "another",
      ),
      ["broughtBack", "ended", "changed", "paused", "changed", "added"],
    );
  }).pipe(Effect.provide(servicesWith([]))),
);
