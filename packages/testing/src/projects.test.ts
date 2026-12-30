import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Approvals } from "@goodbots/core/approvals";
import { Projects } from "@goodbots/core/projects";
import { ScheduleStore } from "@goodbots/core/schedule-store";
import { ThreadStore } from "@goodbots/core/thread-store";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, ActivityId, Actor } from "@goodbots/domain/activity";
import type { Decision } from "@goodbots/domain/approval";
import { Requester } from "@goodbots/domain/approval";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import type { ProjectId } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
import { Schedule, ScheduleId } from "@goodbots/domain/schedule";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Effect, Layer, Struct } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { randal, uuid } from "./fixtures.ts";

const projectsLayer = Layer.mergeAll(Projects.layer, Approvals.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto),
  ),
);

it.effect("creates a project that says it hasn't started, recorded as your activity", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const log = yield* ActivityLog.Service;

    const created = yield* projects.create({ title: "Trip to Rio" });

    const activity = yield* log.latest(10);

    assert.deepStrictEqual([created.title, created.status], ["Trip to Rio", "Not started."]);
    assert.deepStrictEqual(yield* projects.list, [created]);
    assert.deepStrictEqual(
      Array.map(activity, ({ actor, action, projectId }) => [actor, action, projectId]),
      [
        [
          Actor.cases.You.make({}),
          Action.cases.ProjectCreated.make({ projectId: created.id }),
          created.id,
        ],
      ],
    );
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect("keeps how a project's tasks stand, through a new status, as no activity", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });

    yield* projects.setTaskLayout(id, "columns");
    yield* projects.setStatus(id, "Booked.", undefined, {
      by: Actor.cases.Outside.make({ client: "claude-code" }),
      at: yield* DateTime.now,
    });

    const { status, taskLayout } = yield* projects.get(id);

    assert.deepStrictEqual([status, taskLayout], ["Booked.", "columns"]);
    assert.lengthOf(yield* (yield* ActivityLog.Service).latest(10), 2);
  }).pipe(Effect.provide(projectsLayer)),
);

const you = Actor.cases.You.make({});

/** Lets a minute pass, so what follows is later than what came before. */
const later = TestClock.adjust("1 minute");

/** Randal's nth thread in a project, with one turn at work. With a `scheduleId`, that schedule started it. */
const working = Effect.fnUntraced(function* (
  projectId: ProjectId,
  n: number,
  scheduleId?: ScheduleId,
) {
  const threads = yield* ThreadStore.Service;
  const projects = yield* Projects.Service;
  const approvals = yield* Approvals.Service;
  const createdAt = yield* DateTime.now;
  const threadId = ThreadId.fromUuid(uuid(n));
  const turnId = TurnId.fromUuid(uuid(n));

  const messageBy = (author: Author, id: number) =>
    Message.make({
      id: MessageId.fromUuid(uuid(id)),
      threadId,
      turnId,
      author,
      parts: [{ type: "text", text: "Book the flights." }],
      createdAt,
    });

  yield* threads.add(
    Thread.make({
      id: threadId,
      agentId: randal.id,
      projectId,
      ...(scheduleId && { scheduleId }),
      title: "Flights",
      named: "you",
      createdAt,
    }),
    { activityId: ActivityId.fromUuid(uuid(n)), actor: you },
  );

  const queued = Turn.make({
    id: turnId,
    threadId,
    trigger: scheduleId ? Trigger.cases.Schedule.make({}) : Trigger.cases.You.make({}),
    status: "queued",
    createdAt,
    updatedAt: createdAt,
  });

  yield* threads.queue(
    queued,
    messageBy(scheduleId ? Author.cases.Schedule.make({}) : Author.cases.You.make({}), n),
  );

  const move = (event: Event) => Effect.andThen(threads.advance(turnId, event), later);

  yield* move(Event.cases.Start.make({}));

  return {
    say: (status: string) =>
      Effect.gen(function* () {
        yield* projects.setStatus(projectId, status, undefined, {
          by: Actor.cases.Agent.make({ agentId: randal.id }),
          at: yield* DateTime.now,
          threadId,
          turnId,
        });
        yield* later;
      }),
    ask: (name = "SendEmail", ruledBy?: RuledBy) =>
      approvals.request({
        requester: Requester.cases.Agent.make({ agentId: randal.id, threadId, turnId }),
        call: { name, params: {} },
        projectId,
        ...(ruledBy && { ruledBy }),
      }),
    write: (id: number) => threads.append(messageBy(Author.cases.You.make({}), id)),
    finish: move(Event.cases.Finish.make({})),
    /** You write again, and the turn that answers ends by itself. */
    goOn: Effect.gen(function* () {
      const next = TurnId.fromUuid(uuid(n + 50));

      yield* threads.queue(
        Turn.make({ ...queued, id: next }),
        messageBy(Author.cases.You.make({}), n + 50),
      );
      yield* threads.advance(next, Event.cases.Start.make({}));
      yield* threads.advance(next, Event.cases.Finish.make({}));
    }),
    /** You stop it. What it still asks is denied at the same instant, so no time passes. */
    stop: threads.advance(turnId, Event.cases.Cancel.make({})),
    wait: move(Event.cases.Wait.make({})),
    fail: move(Event.cases.Fail.make({ reason: "unreachable" })),
    tryAgain: move(Event.cases.TryAgain.make({})),
  };
});

/** Randal's nth schedule in a project. */
const scheduled = Effect.fnUntraced(function* (projectId: ProjectId, n = 1) {
  const createdAt = yield* DateTime.now;

  const schedule = Schedule.make({
    id: ScheduleId.fromUuid(uuid(n)),
    agentId: randal.id,
    projectId,
    title: "Fares",
    ask: "Look at the fares.",
    when: { days: ["monday"], times: ["07:00"] },
    zone: DateTime.zoneMakeNamedUnsafe("Europe/Madrid"),
    dueAt: createdAt,
    createdAt,
  });

  yield* (yield* ScheduleStore.Service).add(schedule, {
    activityId: ActivityId.fromUuid(uuid(20 + n)),
    actor: you,
  });

  return schedule;
});

/** claude-code writes a status, over MCP. */
const sayOutside = Effect.fnUntraced(function* (projectId: ProjectId, status: string) {
  yield* (yield* Projects.Service).setStatus(projectId, status, undefined, {
    by: Actor.cases.Outside.make({ client: "claude-code" }),
    at: yield* DateTime.now,
  });
});

/** What happened that a project's status may not say. */
const sinceStatus = Effect.fnUntraced(function* (projectId: ProjectId) {
  const projects = yield* Projects.Service;

  return yield* projects.sinceStatus(yield* projects.get(projectId));
});

/** The answer a project's status misses, by what you decided. */
const missedOf = (projectId: ProjectId) =>
  Effect.map(sinceStatus(projectId), ({ missed }) => missed && Struct.omit(missed, ["approval"]));

it.effect(
  "tells that a status was written before your answer, until the turn that asked or one started since says it, even in the same words",
  () =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const approvals = yield* Approvals.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const missed = missedOf(id);

      const answer = (approvalId: Parameters<typeof approvals.decide>[0], as: Decision) =>
        Effect.andThen(approvals.decide(approvalId, as, you), later);

      const older = yield* working(id, 1);
      const asking = yield* working(id, 2);

      yield* asking.say("The flights are found.");

      const [first, second] = [yield* asking.ask(), yield* asking.ask()];
      const asked = yield* missed;

      yield* answer(first.id, "approved");

      const answeredOne = yield* missed;

      yield* answer(second.id, "denied");

      const answeredAll = yield* missed;

      // It ended by itself, so it had its chance to say so.
      yield* asking.finish;

      const hadChance = yield* missed;

      yield* older.say("The hotel is found.");

      const byOlder = yield* missed;

      yield* sayOutside(id, "All is found.");

      const byOutside = yield* missed;

      yield* (yield* working(id, 3)).say("All is found.");

      const saidAgain = yield* missed;

      // Nothing tells what an outside agent knew, so only what you answer from then on counts.
      yield* sayOutside(id, "All is booked.");

      yield* later;

      const outsideAfter = yield* missed;

      yield* answer((yield* older.ask()).id, "approved");

      const answeredOlder = yield* missed;

      yield* (yield* working(id, 4)).say("All is paid.");

      const byNewer = yield* missed;

      const waiting = undefined;
      const denied = { decision: "denied", isAfterStatus: true, isUnsettled: true, waiting };

      assert.deepStrictEqual(
        [asked, answeredOne, answeredAll, hadChance, byOlder, byOutside, saidAgain],
        [
          undefined,
          { ...denied, decision: "approved", waiting: { agentId: randal.id, left: 1 } },
          denied,
          { ...denied, isUnsettled: false },
          { ...denied, isUnsettled: false, isAfterStatus: false },
          undefined,
          undefined,
        ],
      );
      assert.deepStrictEqual(
        [outsideAfter, answeredOlder, byNewer],
        [undefined, { ...denied, decision: "approved" }, undefined],
      );
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect.each([
  { name: "an approval, then stopped", decided: ["approved"], end: "stop", isMissing: true },
  { name: "a denial, then stopped", decided: ["denied"], end: "stop", isMissing: true },
  { name: "a denial, then failed", decided: ["denied"], end: "fail", isMissing: true },
  { name: "only what Stop denied", decided: [], end: "stop", isMissing: false },
] as const)(
  "a turn that heard $name leaves a status open: $isMissing",
  ({ decided, end, isMissing }) =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const approvals = yield* Approvals.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const turn = yield* working(id, 1);

      yield* turn.say("The flights are found.");

      const asked = yield* turn.ask();

      yield* Effect.forEach(decided, (decision) => approvals.decide(asked.id, decision, you));
      yield* later;
      yield* turn[end];

      if (decided.length === 0) {
        yield* approvals.decide(asked.id, "denied", you);
      }

      assert.deepStrictEqual(
        yield* missedOf(id),
        isMissing
          ? { decision: decided[0], isAfterStatus: true, isUnsettled: true, waiting: undefined }
          : undefined,
      );
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect("the turn that heard your answer clears it with a status of its own", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });
    const turn = yield* working(id, 1);

    yield* turn.say("The flights are found.");
    yield* approvals.decide((yield* turn.ask()).id, "approved", you);

    const missed = yield* missedOf(id);

    yield* later;
    yield* turn.say("The flights are booked.");

    assert.deepStrictEqual([missed?.decision, yield* missedOf(id)], ["approved", undefined]);
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect("a turn that failed on your answer leaves a status open until its thread goes on", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });
    const turn = yield* working(id, 1);

    yield* turn.say("The flights are found.");
    yield* approvals.decide((yield* turn.ask()).id, "approved", you);
    yield* turn.fail;

    const failed = yield* missedOf(id);

    yield* turn.goOn;

    const wentOn = yield* missedOf(id);

    assert.deepStrictEqual([failed?.isUnsettled, wentOn?.isUnsettled], [true, false]);
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect("misses only an answer that none who wrote the same status knew", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });

    const [one, other, asking] = [
      yield* working(id, 1),
      yield* working(id, 2),
      yield* working(id, 3),
    ];

    yield* one.say("The flights are found.");
    yield* approvals.decide((yield* asking.ask()).id, "approved", you);
    yield* later;

    const before = yield* missedOf(id);

    yield* other.say("The flights are found.");

    const again = yield* missedOf(id);

    yield* (yield* working(id, 4)).say("The flights are booked.");
    yield* other.say("The flights are booked.");

    assert.deepStrictEqual(
      [before?.isAfterStatus, again?.isAfterStatus, yield* missedOf(id)],
      [true, false, undefined],
    );
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect("misses no answer given in another project", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });
    const elsewhere = yield* projects.create({ title: "Lima" });

    yield* (yield* working(id, 1)).say("The flights are found.");
    yield* approvals.decide((yield* (yield* working(elsewhere.id, 2)).ask()).id, "denied", you);

    assert.isUndefined(yield* missedOf(id));
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect.each(["first", "last"] as const)(
  "misses no answer that the %s who wrote the same status knew",
  (knowing) =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const approvals = yield* Approvals.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const [older, asking] = [yield* working(id, 1), yield* working(id, 2)];

      yield* approvals.decide((yield* asking.ask()).id, "approved", you);
      yield* later;

      for (const turn of knowing === "first" ? [asking, older] : [older, asking]) {
        yield* turn.say("The flights are booked.");
      }

      assert.isUndefined(yield* missedOf(id));
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect("misses an answer to an agent goodbots doesn't run, as one that is settled", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });

    yield* (yield* working(id, 1)).say("The flights are found.");

    const asked = yield* approvals.request({
      requester: Requester.cases.Outside.make({ client: "claude-code" }),
      call: { name: "Bash", params: {} },
      projectId: id,
    });

    yield* approvals.decide(asked.id, "approved", you);

    assert.deepStrictEqual(yield* missedOf(id), {
      decision: "approved",
      isAfterStatus: true,
      isUnsettled: false,
      waiting: undefined,
    });
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect("names as waiting only an agent that heard your answer and still runs", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });
    const [other, asking] = [yield* working(id, 1), yield* working(id, 2)];

    yield* asking.say("The flights are found.");
    // It waits for an answer too, but heard none.
    yield* other.ask();

    const answered = yield* asking.ask();

    yield* asking.ask();
    yield* approvals.decide(answered.id, "approved", you);

    const waiting = yield* missedOf(id);

    yield* later;
    yield* asking.stop;

    const stopped = yield* missedOf(id);

    assert.deepStrictEqual(
      [waiting?.waiting, stopped?.decision, stopped?.waiting],
      [{ agentId: randal.id, left: 1 }, "approved", undefined],
    );
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect('leaves out what "Stop here" denied before it stopped the turn', () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });
    const turn = yield* working(id, 1);

    yield* turn.say("The flights are found.");

    const email = yield* turn.ask();
    const goOn = yield* turn.ask("Book", RuledBy.cases.ManyCalls.make({ count: 10 }));

    yield* approvals.decide(goOn.id, "denied", you);
    yield* later;
    yield* approvals.decide(email.id, "denied", you);
    yield* later;
    yield* turn.stop;

    assert.strictEqual((yield* sinceStatus(id)).missed, undefined);
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect('never says a status misses your "Keep going"', () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });
    const turn = yield* working(id, 1);

    yield* turn.say("The flights are found.");

    const goOn = yield* turn.ask("Book", RuledBy.cases.ManyCalls.make({ count: 10 }));

    yield* approvals.decide(goOn.id, "approved", you);

    assert.isUndefined(yield* missedOf(id));
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect.each(["approved", "denied"] as const)(
  "never says a status misses your answer to setting a status: %s",
  (decision) =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const approvals = yield* Approvals.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const turn = yield* working(id, 1);

      yield* turn.say("The flights are found.");
      yield* approvals.decide((yield* turn.ask("SetProjectStatus")).id, decision, you);

      assert.strictEqual((yield* sinceStatus(id)).missed, undefined);
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect(
  "counts the threads that finished since a status was last said, without the turn that said it and the runs you wrote nothing in",
  () =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const elsewhere = yield* projects.create({ title: "Lima" });

      const before = yield* working(id, 1);

      yield* before.finish;

      const saying = yield* working(id, 2);
      const finishing = yield* working(id, 3);

      yield* saying.say("The flights are found.");
      yield* saying.finish;

      const nothing = yield* sinceStatus(id);

      yield* finishing.finish;
      yield* (yield* working(id, 9)).stop;
      yield* (yield* working(id, 10)).fail;
      yield* (yield* working(elsewhere.id, 4)).finish;
      yield* working(id, 5);

      const schedule = yield* scheduled(id);
      const run = yield* working(id, 7, schedule.id);

      yield* run.finish;

      const one = yield* sinceStatus(id);

      yield* run.write(8);

      const two = yield* sinceStatus(id);

      yield* (yield* working(id, 6)).say("The flights are found.");

      const again = yield* sinceStatus(id);

      assert.deepStrictEqual(
        [nothing, one, two, again],
        [
          { missed: undefined, finishedThreads: 0 },
          { missed: undefined, finishedThreads: 1 },
          { missed: undefined, finishedThreads: 2 },
          { missed: undefined, finishedThreads: 0 },
        ],
      );
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect("names the answer that leaves its status open before a later one that doesn't", () =>
  Effect.gen(function* () {
    const projects = yield* Projects.Service;
    const approvals = yield* Approvals.Service;
    const { id } = yield* projects.create({ title: "Trip to Rio" });
    const [first, second] = [yield* working(id, 1), yield* working(id, 2)];

    yield* (yield* working(id, 3)).say("The flights are found.");
    yield* approvals.decide((yield* first.ask()).id, "denied", you);
    yield* later;
    yield* approvals.decide((yield* second.ask()).id, "approved", you);
    yield* second.finish;

    const open = yield* missedOf(id);

    yield* first.finish;

    const latest = yield* missedOf(id);

    assert.deepStrictEqual(
      [open?.decision, open?.isUnsettled, latest?.decision, latest?.isUnsettled],
      ["denied", true, "approved", false],
    );
  }).pipe(Effect.provide(projectsLayer)),
);

/** The numbers of a project's threads at work, and of those that failed. */
const workIn = Effect.fnUntraced(function* (projectId: ProjectId) {
  const { working, failed } = yield* (yield* Projects.Service).work(projectId);

  const numbers = (all: typeof working) =>
    Array.map(all, ({ thread }) => Number(thread.id.slice(-2)));

  return [numbers(working), numbers(failed)];
});

it.effect(
  "tells which of its threads work and which failed, until they go on or a week passed, and not what waits, ended or is elsewhere",
  () =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const elsewhere = yield* projects.create({ title: "Lima" });

      yield* working(id, 1);
      yield* working(id, 2);
      yield* (yield* working(id, 3)).wait;
      yield* (yield* working(id, 4)).finish;
      yield* (yield* working(id, 5)).stop;
      yield* working(elsewhere.id, 6);

      const failing = yield* working(id, 7);

      yield* failing.fail;
      yield* (yield* working(id, 8)).fail;

      const goingOn = yield* working(id, 10);

      yield* goingOn.fail;

      const failed = yield* workIn(id);

      yield* failing.tryAgain;
      yield* goingOn.goOn;

      const again = yield* workIn(id);

      yield* TestClock.adjust("7 days");
      yield* working(id, 9);

      const weekLater = yield* workIn(id);

      assert.deepStrictEqual(
        [failed, again, weekLater],
        [
          [
            [1, 2],
            [10, 8, 7],
          ],
          [[1, 2, 7], [8]],
          [[9], []],
        ],
      );
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect("tells that a schedule's run failed until its next run starts, not another's", () =>
  Effect.gen(function* () {
    const { id } = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
    const { id: scheduleId } = yield* scheduled(id);
    const other = yield* scheduled(id, 2);

    yield* (yield* working(id, 1, scheduleId)).fail;
    yield* (yield* working(id, 3, other.id)).finish;

    const failed = yield* workIn(id);

    yield* (yield* working(id, 4, scheduleId)).finish;

    assert.deepStrictEqual(
      [failed, yield* workIn(id)],
      [
        [[], [1]],
        [[], []],
      ],
    );
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect("tells that a schedule's run failed though the one before it went well", () =>
  Effect.gen(function* () {
    const { id } = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
    const { id: scheduleId } = yield* scheduled(id);

    yield* (yield* working(id, 1, scheduleId)).finish;
    yield* (yield* working(id, 2, scheduleId)).fail;

    assert.deepStrictEqual(yield* workIn(id), [[], [2]]);
  }).pipe(Effect.provide(projectsLayer)),
);
