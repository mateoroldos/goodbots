import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { ProjectStore } from "@goodbots/core/project-store";
import { ThreadStore } from "@goodbots/core/thread-store";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, Activity, ActivityId, Actor } from "@goodbots/domain/activity";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { Project, ProjectId } from "@goodbots/domain/project";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, next, Trigger, Turn, TurnConflict, TurnId } from "@goodbots/domain/turn";
import { Array, Cause, Effect, Exit, Number, Option, Result, Schema } from "effect";
import { noon, randal, uuid } from "./fixtures.ts";

const database = SqliteDatabase.layer({ filename: ":memory:" });

const project = Project.make({
  id: ProjectId.fromUuid(uuid(1)),
  title: "Trip to Rio",
  status: "Flights booked for two of three.",
  createdAt: noon,
});

const older = Thread.make({
  id: ThreadId.fromUuid(uuid(1)),
  agentId: randal.id,
  projectId: project.id,
  title: "Flights for Sofi",
  createdAt: noon,
});

const newer = Thread.make({
  id: ThreadId.fromUuid(uuid(2)),
  agentId: randal.id,
  title: "Gift for Juli",
  createdAt: noon,
});

/** The turn every test message in `older` belongs to. */
const queued = Turn.make({
  id: TurnId.fromUuid(uuid(1)),
  threadId: older.id,
  trigger: Trigger.cases.You.make({}),
  status: "queued",
  createdAt: noon,
  updatedAt: noon,
});

const message = (n: number, text: string) =>
  Message.make({
    id: MessageId.fromUuid(uuid(n)),
    threadId: older.id,
    turnId: queued.id,
    author: Author.cases.You.make({}),
    parts: [{ type: "text", text }],
    createdAt: noon,
  });

/** You did it, at `noon`, as the nth activity. */
const youDid = (n: number, action: Action) => ({
  id: ActivityId.fromUuid(uuid(n)),
  actor: Actor.cases.You.make({}),
  action,
  createdAt: noon,
});

/** You did it, as the nth activity. */
const byYou = (n: number) => ({
  activityId: ActivityId.fromUuid(uuid(n)),
  actor: Actor.cases.You.make({}),
});

const projectCreated = Activity.make({
  ...youDid(1, Action.cases.ProjectCreated.make({ projectId: project.id })),
  projectId: project.id,
});

const olderStarted = Activity.make({
  ...youDid(2, Action.cases.ThreadStarted.make({ threadId: older.id })),
  projectId: project.id,
});

const newerStarted = Activity.make(
  youDid(3, Action.cases.ThreadStarted.make({ threadId: newer.id })),
);

it.effect("keeps projects and threads in order, each with the activity that created it", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;
    const threads = yield* ThreadStore.Service;
    const log = yield* ActivityLog.Service;

    yield* projects.add(project, byYou(1));
    yield* threads.add(newer, byYou(3));
    yield* threads.add(older, byYou(2));

    assert.deepStrictEqual(yield* projects.list, [project]);
    assert.deepStrictEqual(yield* threads.list, [newer, older]);
    assert.deepStrictEqual(yield* threads.get(older.id), older);
    assert.deepStrictEqual(yield* log.list, [newerStarted, olderStarted, projectCreated]);
  }).pipe(Effect.provide(database)),
);

it.effect(
  "sets a project's status with the activity that set it, and refuses a missing project",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const log = yield* ActivityLog.Service;

      const byRandal = {
        activityId: ActivityId.fromUuid(uuid(4)),
        actor: Actor.cases.Agent.make({ agentId: randal.id }),
      };

      yield* projects.add(project, byYou(1));

      const changed = yield* projects.setStatus(project.id, "All three booked.", byRandal);

      const missing = yield* Effect.flip(
        projects.setStatus(ProjectId.fromUuid(uuid(9)), "Done.", byRandal),
      );

      const [latest] = yield* log.list;

      assert.deepStrictEqual(yield* projects.list, [changed]);
      assert.strictEqual(changed.status, "All three booked.");
      assert.strictEqual(missing._tag, "ProjectNotFound");
      assert.deepStrictEqual(latest && [latest.actor, latest.action, latest.projectId], [
        byRandal.actor,
        Action.cases.ProjectStatusSet.make({ projectId: project.id, status: "All three booked." }),
        project.id,
      ]);
      assert.strictEqual((yield* log.list).length, 2);
    }).pipe(Effect.provide(database)),
);

it.effect.prop(
  "returns a thread's messages oldest first, whatever order they arrive in",
  [Schema.UniqueArray(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 999 })))],
  ([arrival]) =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const threads = yield* ThreadStore.Service;

      yield* projects.add(project, byYou(1));
      yield* threads.add(older, byYou(2));
      yield* threads.add(newer, byYou(3));
      yield* threads.queue(queued, message(0, "Book Sofi."));

      yield* Effect.forEach(arrival, (n) => threads.append(message(n, `Message ${n}`)));

      assert.deepStrictEqual(yield* threads.history(older.id), [
        message(0, "Book Sofi."),
        ...Array.map(Array.sort(arrival, Number.Order), (n) => message(n, `Message ${n}`)),
      ]);
      assert.deepStrictEqual(yield* threads.history(newer.id), []);
    }).pipe(Effect.provide(database)),
);

it.effect("refuses a thread in a missing project and writes nothing", () =>
  Effect.gen(function* () {
    const threads = yield* ThreadStore.Service;
    const log = yield* ActivityLog.Service;

    const error = yield* Effect.flip(threads.add(older, byYou(2)));

    assert.strictEqual(error._tag, "ProjectNotFound");
    assert.deepStrictEqual(yield* threads.list, []);
    assert.deepStrictEqual(yield* log.list, []);
  }).pipe(Effect.provide(database)),
);

it.effect("refuses to read or write a missing thread", () =>
  Effect.gen(function* () {
    const threads = yield* ThreadStore.Service;

    const errors = yield* Effect.all([
      Effect.flip(threads.get(older.id)),
      Effect.flip(threads.append(message(1, "Hi"))),
      Effect.flip(threads.history(older.id)),
    ]);

    assert.deepStrictEqual(
      Array.map(errors, ({ _tag }) => _tag),
      ["ThreadNotFound", "ThreadNotFound", "ThreadNotFound"],
    );
  }).pipe(Effect.provide(database)),
);

it.effect("never overwrites: a duplicate id is a defect", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;

    yield* projects.add(project, byYou(1));

    const exit = yield* Effect.exit(projects.add(project, byYou(3)));

    assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
  }).pipe(Effect.provide(database)),
);

it.effect.prop(
  "moves a turn only as its rules allow, and refuses the rest without changing it",
  [Schema.Array(Event)],
  ([events]) =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const threads = yield* ThreadStore.Service;

      const yours = message(1, "Book Sofi.");

      yield* projects.add(project, byYou(1));
      yield* threads.add(older, byYou(2));
      yield* threads.queue(queued, yours);

      let expected = queued.status;

      for (const event of events) {
        const moved = yield* Effect.result(threads.advance(queued.id, event));

        const allowed = next(expected, event);

        assert.deepStrictEqual(
          Result.map(moved, ({ status }) => status),
          Option.match(allowed, {
            onNone: () =>
              Result.fail(
                new TurnConflict({ turnId: queued.id, status: expected, event: event._tag }),
              ),
            onSome: Result.succeed,
          }),
        );

        expected = Option.getOrElse(allowed, () => expected);
      }

      const [stored] = yield* threads.turns(older.id);

      assert.strictEqual(stored?.status, expected);
      assert.deepStrictEqual(stored?.trigger, queued.trigger);
      assert.deepStrictEqual(yield* threads.history(older.id), [yours]);
    }).pipe(Effect.provide(database)),
);
