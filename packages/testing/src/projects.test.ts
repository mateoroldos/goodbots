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
import { Array, DateTime, Effect, Layer } from "effect";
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

  yield* threads.queue(
    Turn.make({
      id: turnId,
      threadId,
      trigger: scheduleId ? Trigger.cases.Schedule.make({}) : Trigger.cases.You.make({}),
      status: "queued",
      createdAt,
      updatedAt: createdAt,
    }),
    messageBy(scheduleId ? Author.cases.Schedule.make({}) : Author.cases.You.make({}), n),
  );

  const move = (event: Event) => Effect.andThen(threads.advance(turnId, event), later);

  yield* move(Event.cases.Start.make({}));

  return {
    say: (status: string) =>
      Effect.gen(function* () {
        const at = yield* DateTime.now;
        const actor = Actor.cases.Agent.make({ agentId: randal.id });

        yield* projects.setStatus(
          projectId,
          status,
          undefined,
          { at, source: { threadId, turnId } },
          actor,
        );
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
    /** You stop it. What it still asks is denied at the same instant, so no time passes. */
    stop: threads.advance(turnId, Event.cases.Cancel.make({})),
    wait: move(Event.cases.Wait.make({})),
    fail: move(Event.cases.Fail.make({ reason: "unreachable" })),
    tryAgain: move(Event.cases.TryAgain.make({})),
  };
});

/** Randal's schedule in a project. */
const scheduled = Effect.fnUntraced(function* (projectId: ProjectId) {
  const createdAt = yield* DateTime.now;

  const schedule = Schedule.make({
    id: ScheduleId.fromUuid(uuid(1)),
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
    activityId: ActivityId.fromUuid(uuid(20)),
    actor: you,
  });

  return schedule;
});

/** What a project's status can't speak of, with what you decided for the answer. */
const unheardOf = (projectId: ProjectId) =>
  Effect.map(
    Projects.Service.use((projects) => projects.sinceStatus(projectId)),
    ({ unheard }) => unheard && { ...unheard, answer: unheard.answer.status },
  );

it.effect(
  "tells that a status was written before your answer, until the turn that asked or one started since says it, even in the same words",
  () =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const approvals = yield* Approvals.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const unheard = unheardOf(id);

      const answer = (approvalId: Parameters<typeof approvals.decide>[0], as: Decision) =>
        Effect.andThen(approvals.decide(approvalId, as, you), later);

      const older = yield* working(id, 1);
      const asking = yield* working(id, 2);

      yield* asking.say("The flights are found.");

      const [first, second] = [yield* asking.ask(), yield* asking.ask()];
      const asked = yield* unheard;

      yield* answer(first.id, "approved");

      const answeredOne = yield* unheard;

      yield* answer(second.id, "denied");

      const answeredAll = yield* unheard;

      // It ended by itself, so it had its chance to say so.
      yield* asking.finish;

      const hadChance = yield* unheard;

      yield* older.say("The hotel is found.");

      const byOlder = yield* unheard;

      yield* projects.setStatus(
        id,
        "All is found.",
        undefined,
        undefined,
        Actor.cases.Outside.make({ client: "claude-code" }),
      );

      const byOutside = yield* unheard;

      yield* (yield* working(id, 3)).say("All is found.");

      const saidAgain = yield* unheard;

      // Nothing tells what an outside agent knew, so only what you answer from then on counts.
      yield* projects.setStatus(
        id,
        "All is booked.",
        undefined,
        undefined,
        Actor.cases.Outside.make({ client: "claude-code" }),
      );

      yield* later;

      const outsideAfter = yield* unheard;

      yield* answer((yield* older.ask()).id, "approved");

      const answeredOlder = yield* unheard;

      yield* (yield* working(id, 4)).say("All is paid.");

      const byNewer = yield* unheard;

      const waiting = undefined;
      const denied = { answer: "denied", isAfterStatus: true, isOpen: true, waiting };

      assert.deepStrictEqual(
        [asked, answeredOne, answeredAll, hadChance, byOlder, byOutside, saidAgain],
        [
          undefined,
          { ...denied, answer: "approved", waiting: { agentId: randal.id, left: 1 } },
          denied,
          { ...denied, isOpen: false },
          { ...denied, isOpen: false, isAfterStatus: false },
          undefined,
          undefined,
        ],
      );
      assert.deepStrictEqual(
        [outsideAfter, answeredOlder, byNewer],
        [undefined, { ...denied, answer: "approved" }, undefined],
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
        yield* unheardOf(id),
        isMissing
          ? { answer: decided[0], isAfterStatus: true, isOpen: true, waiting: undefined }
          : undefined,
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

    assert.strictEqual((yield* projects.sinceStatus(id)).unheard, undefined);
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

      assert.strictEqual((yield* projects.sinceStatus(id)).unheard, undefined);
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect(
  "counts the threads that ended since a status was last said, without the turn that said it and the runs you wrote nothing in",
  () =>
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const { id } = yield* projects.create({ title: "Trip to Rio" });
      const elsewhere = yield* projects.create({ title: "Lima" });

      const before = yield* working(id, 1);

      yield* before.finish;

      const saying = yield* working(id, 2);
      const stopped = yield* working(id, 3);

      yield* saying.say("The flights are found.");
      yield* saying.finish;

      const nothing = yield* projects.sinceStatus(id);

      yield* stopped.stop;
      yield* (yield* working(elsewhere.id, 4)).finish;
      yield* working(id, 5);

      const schedule = yield* scheduled(id);
      const run = yield* working(id, 7, schedule.id);

      yield* run.finish;

      const one = yield* projects.sinceStatus(id);

      yield* run.write(8);

      const two = yield* projects.sinceStatus(id);

      yield* (yield* working(id, 6)).say("The flights are found.");

      const again = yield* projects.sinceStatus(id);

      assert.deepStrictEqual(
        [nothing, one, two, again],
        [
          { unheard: undefined, ended: 0 },
          { unheard: undefined, ended: 1 },
          { unheard: undefined, ended: 2 },
          { unheard: undefined, ended: 0 },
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

    const open = yield* unheardOf(id);

    yield* first.finish;

    const latest = yield* unheardOf(id);

    assert.deepStrictEqual(
      [open?.answer, open?.isOpen, latest?.answer, latest?.isOpen],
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

      const failed = yield* workIn(id);

      yield* failing.tryAgain;

      const again = yield* workIn(id);

      yield* TestClock.adjust("7 days");
      yield* working(id, 9);

      const weekLater = yield* workIn(id);

      assert.deepStrictEqual(
        [failed, again, weekLater],
        [
          [
            [1, 2],
            [8, 7],
          ],
          [[1, 2, 7], [8]],
          [[9], []],
        ],
      );
    }).pipe(Effect.provide(projectsLayer)),
);

it.effect("tells which threads failed at their last turn, anywhere, until they go on", () =>
  Effect.gen(function* () {
    const { id } = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
    const threads = yield* ThreadStore.Service;

    yield* working(id, 1);
    yield* (yield* working(id, 2)).finish;
    yield* (yield* working(id, 3)).stop;
    yield* (yield* working(id, 4)).fail;

    const failing = yield* working(id, 5);

    yield* failing.fail;

    const failed = yield* threads.failed;

    yield* failing.tryAgain;

    assert.deepStrictEqual(
      [failed, yield* threads.failed].map((ids) => ids.map((id) => Number(id.slice(-2)))),
      [[4, 5], [4]],
    );
  }).pipe(Effect.provide(projectsLayer)),
);

it.effect("tells that a schedule's run failed until its next run starts", () =>
  Effect.gen(function* () {
    const { id } = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
    const { id: scheduleId } = yield* scheduled(id);

    yield* (yield* working(id, 1, scheduleId)).fail;

    const failed = yield* workIn(id);

    yield* (yield* working(id, 2, scheduleId)).finish;

    assert.deepStrictEqual(
      [failed, yield* workIn(id)],
      [
        [[], [1]],
        [[], []],
      ],
    );
  }).pipe(Effect.provide(projectsLayer)),
);
