import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { ApprovalStore } from "@goodbots/core/approval-store";
import { FileStore } from "@goodbots/core/file-store";
import { MemoryStore } from "@goodbots/core/memory-store";
import { ProjectStore } from "@goodbots/core/project-store";
import { ThreadStore } from "@goodbots/core/thread-store";
import { SqliteDatabase } from "./database.ts";
import { AgentId } from "@goodbots/domain/agent";
import {
  Action,
  Activity,
  ActivityId,
  Actor,
  changeStartedUnasked,
} from "@goodbots/domain/activity";
import { Approval, ApprovalId, CallIdTaken, Requester } from "@goodbots/domain/approval";
import { FileContent, FileId, StoredFile } from "@goodbots/domain/file";
import { Memory, MemoryId } from "@goodbots/domain/memory";
import { Author, callIdIn, Message, MessageId } from "@goodbots/domain/message";
import { Origin } from "@goodbots/domain/origin";
import type { StatusWriting } from "@goodbots/domain/project";
import { Project, ProjectId } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
import { CommitId, Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, next, Trigger, Turn, TurnConflict, TurnId } from "@goodbots/domain/turn";
import { WebUrl } from "@goodbots/domain/web";
import { Database } from "bun:sqlite";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Array,
  Cause,
  DateTime,
  Effect,
  Exit,
  Layer,
  Number,
  Option,
  Result,
  Scheduler,
  Schema,
  Stream,
} from "effect";
import { TestClock } from "effect/testing";
import { noon, randal, uuid } from "./test-fixtures.ts";

const database = SqliteDatabase.layer({ filename: ":memory:" });

/** Runs `effect` with fibers taking turns after every step, so writes asked for at once really overlap. */
const interleaved = Effect.provideService(Scheduler.MaxOpsBeforeYield, 1);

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
  // Its first message, cut.
  named: "message",
  createdAt: noon,
});

const newer = Thread.make({
  id: ThreadId.fromUuid(uuid(2)),
  agentId: randal.id,
  title: "Gift for Juli",
  named: "you",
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

/** Randal did it, as the nth activity. */
const byRandal = (n: number) => ({
  activityId: ActivityId.fromUuid(uuid(n)),
  actor: Actor.cases.Agent.make({ agentId: randal.id }),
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

it.effect("lists the threads by when they started, whatever clock named them", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;
    const threads = yield* ThreadStore.Service;
    const last = Thread.make({ ...older, createdAt: DateTime.add(noon, { minutes: 1 }) });

    yield* projects.add(project, byYou(1));
    yield* threads.add(newer, byYou(2));
    yield* threads.add(last, byYou(3));

    assert.deepStrictEqual(yield* threads.list, [last, newer]);
  }).pipe(Effect.provide(database)),
);

it.effect(
  "keeps projects and threads in order, each with the activity that created it, the newest first",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const threads = yield* ThreadStore.Service;
      const log = yield* ActivityLog.Service;

      yield* projects.add(project, byYou(1));
      // Both started at noon, so their ids order them.
      yield* threads.add(older, byYou(2));
      yield* threads.add(newer, byYou(3));

      assert.deepStrictEqual(yield* projects.list, [project]);
      assert.deepStrictEqual(yield* threads.list, [newer, older]);
      assert.deepStrictEqual(yield* threads.get(older.id), older);
      assert.deepStrictEqual(yield* log.latest(10), [newerStarted, olderStarted, projectCreated]);
      assert.deepStrictEqual(yield* log.latest(2), [newerStarted, olderStarted]);
      assert.strictEqual(yield* log.countSince(noon), 3);
      assert.strictEqual(yield* log.countSince(DateTime.add(noon, { milliseconds: 1 })), 0);
    }).pipe(Effect.provide(database)),
);

/** Moves the clock to `hours` after noon. */
const at = (hours: number) =>
  TestClock.setTime(DateTime.toEpochMillis(DateTime.add(noon, { hours })));

/** claude-code writes a status over MCP, `hours` after noon. */
const byOutside = (hours: number) => ({
  by: Actor.cases.Outside.make({ client: "claude-code" }),
  at: DateTime.add(noon, { hours }),
});

/** The nth activity's id. */
const activity = (n: number) => ActivityId.fromUuid(uuid(n));

it.effect(
  "sets a project's status with who wrote it, when, and in which turn, keeps who wrote it first when it is set again, and refuses a missing project",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const log = yield* ActivityLog.Service;
      const origins = [Origin.cases.Client.make({ client: "claude-code" })] as const;

      const byAgent = {
        by: byRandal(4).actor,
        at: DateTime.add(noon, { hours: 4 }),
        threadId: ThreadId.fromUuid(uuid(4)),
        turnId: TurnId.fromUuid(uuid(4)),
      };

      const set = (status: string, writing: StatusWriting, n: number) =>
        projects.setStatus(project.id, status, undefined, writing, activity(n));

      yield* projects.add(project, byYou(1));

      const written = yield* projects.setStatus(
        project.id,
        "Two booked.",
        origins,
        byOutside(1),
        activity(3),
      );

      // You approved it an hour after its agent wrote it.
      yield* at(5);

      const again = yield* set("Two booked.", byAgent, 4);
      const changed = yield* set("All three booked.", byOutside(6), 5);

      const missing = yield* Effect.flip(
        projects.setStatus(
          ProjectId.fromUuid(uuid(9)),
          "Done.",
          undefined,
          byOutside(6),
          activity(6),
        ),
      );

      assert.deepStrictEqual(written, {
        ...project,
        status: "Two booked.",
        statusOrigins: origins,
        statusWritten: { first: byOutside(1) },
      });
      // An agent that repeats the words it was given clears nothing.
      assert.deepStrictEqual(again, {
        ...written,
        statusWritten: { first: byOutside(1), again: byAgent },
      });
      assert.deepStrictEqual(changed, {
        ...project,
        status: "All three booked.",
        statusWritten: { first: byOutside(6) },
      });
      assert.deepStrictEqual(yield* projects.list, [changed]);
      assert.strictEqual(missing._tag, "ProjectNotFound");
      assert.deepStrictEqual(
        Array.map(yield* log.latest(3), ({ id, actor, action, projectId, createdAt }) => [
          id,
          actor,
          action,
          projectId,
          createdAt,
        ]),
        [
          [
            activity(5),
            byOutside(6).by,
            Action.cases.ProjectStatusSet.make({
              projectId: project.id,
              status: "All three booked.",
            }),
            project.id,
            DateTime.add(noon, { hours: 5 }),
          ],
          [
            activity(4),
            byAgent.by,
            Action.cases.ProjectStatusSetAgain.make({
              projectId: project.id,
              status: "Two booked.",
            }),
            project.id,
            DateTime.add(noon, { hours: 5 }),
          ],
          [
            activity(3),
            byOutside(1).by,
            Action.cases.ProjectStatusSet.make({ projectId: project.id, status: "Two booked." }),
            project.id,
            DateTime.makeUnsafe(0),
          ],
        ],
      );
      assert.strictEqual((yield* log.latest(10)).length, 4);
    }).pipe(Effect.provide(database)),
);

it.effect(
  "stores an approval once per call, even asked twice at once, refuses its call id for another call, decides it once, and records who asked and who decided",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const approvals = yield* ApprovalStore.Service;
      const log = yield* ActivityLog.Service;

      const asked = (n: number, projectId = project.id) =>
        Approval.make({
          id: ApprovalId.fromUuid(uuid(n)),
          requester: Requester.cases.Outside.make({ client: "claude-code", session: "s-1" }),
          call: { name: "Bash", params: { command: "git push" }, callId: "toolu_1" },
          projectId,
          status: "pending",
          createdAt: noon,
        });

      yield* projects.add(project, byYou(1));

      const [first, again] = yield* Effect.all(
        [
          approvals.request(asked(1), ActivityId.fromUuid(uuid(2))),
          approvals.request(asked(2), ActivityId.fromUuid(uuid(3))),
        ],
        { concurrency: "unbounded" },
      ).pipe(interleaved);

      const taken = yield* Effect.flip(
        approvals.request(
          Approval.make({
            ...asked(8),
            call: { name: "Bash", params: { command: "git push --force" }, callId: "toolu_1" },
          }),
          ActivityId.fromUuid(uuid(8)),
        ),
      );

      const missing = yield* Effect.flip(
        approvals.request(
          Approval.make({
            ...asked(3, ProjectId.fromUuid(uuid(9))),
            call: { name: "Bash", params: {} },
          }),
          ActivityId.fromUuid(uuid(4)),
        ),
      );

      const pending = yield* approvals.pending;
      const approved = yield* approvals.decide(first.id, "approved", byYou(5));
      const twice = yield* approvals.decide(first.id, "approved", byYou(6));
      const conflict = yield* Effect.flip(approvals.decide(first.id, "denied", byYou(7)));

      const entries = yield* log.latest(10);

      assert.deepStrictEqual(again, first);
      assert.deepStrictEqual(taken, new CallIdTaken({ callId: "toolu_1", approvalId: first.id }));
      assert.strictEqual(missing._tag, "ProjectNotFound");
      assert.deepStrictEqual(pending, [first]);
      assert.deepStrictEqual(
        [approved.status, approved.decidedAt !== undefined],
        ["approved", true],
      );
      assert.deepStrictEqual(twice, approved);
      assert.strictEqual(conflict._tag, "ApprovalConflict");
      assert.deepStrictEqual(yield* approvals.pending, []);
      assert.deepStrictEqual(
        Array.map(entries, ({ actor, action }) => [actor._tag, action._tag]),
        [
          ["You", "ApprovalDecided"],
          ["Outside", "ApprovalRequested"],
          ["You", "ProjectCreated"],
        ],
      );
    }).pipe(Effect.provide(database)),
);

it.effect("decides an approval once when you approve and deny it at the same moment", () =>
  Effect.gen(function* () {
    const approvals = yield* ApprovalStore.Service;
    const log = yield* ActivityLog.Service;

    const asked = yield* approvals.request(
      Approval.make({
        id: ApprovalId.fromUuid(uuid(1)),
        requester: Requester.cases.Outside.make({ client: "claude-code" }),
        call: { name: "Bash", params: { command: "git push" } },
        status: "pending",
        createdAt: noon,
      }),
      ActivityId.fromUuid(uuid(1)),
    );

    const exits = yield* Effect.all(
      [
        Effect.exit(approvals.decide(asked.id, "approved", byYou(2))),
        Effect.exit(approvals.decide(asked.id, "denied", byYou(3))),
      ],
      { concurrency: "unbounded" },
    ).pipe(interleaved);

    const stored = yield* approvals.get(asked.id);

    const decided = Array.filter(yield* log.latest(10), ({ action }) =>
      Action.guards.ApprovalDecided(action),
    );

    assert.deepStrictEqual(
      Array.map(exits, (exit) => (Exit.isSuccess(exit) ? exit.value.status : "conflict")).sort(),
      [stored.status, "conflict"].sort(),
    );
    assert.strictEqual(decided.length, 1);
  }).pipe(Effect.provide(database)),
);

it.effect(
  "refuses a row that points to a row that doesn't exist, and won't open a database that has one",
  () =>
    Effect.gen(function* () {
      const folder = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "goodbots-"))),
        (path) => Effect.promise(() => rm(path, { recursive: true })),
      );

      const filename = join(folder, "goodbots.sqlite");

      yield* Effect.gen(function* () {
        const projects = yield* ProjectStore.Service;
        const threads = yield* ThreadStore.Service;

        yield* projects.add(project, byYou(1));
        yield* threads.add(older, byYou(2));

        // No turn `queued` is stored.
        const unqueued = yield* Effect.exit(threads.append(message(1, "Book Sofi.")));

        assert.isTrue(Exit.hasDies(unqueued));
      }).pipe(Effect.provide(SqliteDatabase.layer({ filename })));

      // A second connection has foreign keys off, as SQLite starts.
      const raw = new Database(filename);

      raw.run(
        "INSERT INTO message (id, thread_id, turn_id, author, parts, created_at) VALUES ('msg_1', 'thr_1', 'trn_1', '{}', '[]', '')",
      );
      raw.close();

      const opened = yield* Effect.exit(
        Effect.scoped(Layer.build(SqliteDatabase.layer({ filename }))),
      );

      assert.isTrue(Exit.hasDies(opened));
    }),
);

it.effect("lets no other user read the database, also one that was there", () =>
  Effect.gen(function* () {
    const folder = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "goodbots-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true })),
    );

    const filename = join(folder, "goodbots.sqlite");

    yield* Effect.promise(() => writeFile(filename, "", { mode: 0o644 }));
    yield* Layer.build(SqliteDatabase.layer({ filename }));

    const modes = yield* Effect.forEach(["", "-wal", "-shm"], (end) =>
      Effect.map(
        Effect.promise(() => stat(`${filename}${end}`)),
        ({ mode }) => mode & 0o777,
      ),
    );

    assert.deepStrictEqual(modes, [0o600, 0o600, 0o600]);
  }),
);

it.effect("refuses a database another goodbots has open, until that one closes", () =>
  Effect.gen(function* () {
    const folder = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "goodbots-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true })),
    );

    const filename = join(folder, "goodbots.sqlite");
    const open = Layer.build(SqliteDatabase.layer({ filename }));

    const second = yield* Effect.scoped(Effect.andThen(open, Effect.exit(Effect.scoped(open))));

    assert.deepStrictEqual(
      second,
      Exit.die(new Error(`Another goodbots is running on ${filename}. Stop it first.`)),
    );

    yield* Effect.scoped(open);
  }),
);

it.effect("refuses a database a newer goodbots changed, and leaves it as it was", () =>
  Effect.gen(function* () {
    const folder = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "goodbots-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true })),
    );

    const filename = join(folder, "goodbots.sqlite");
    const open = Effect.scoped(Layer.build(SqliteDatabase.layer({ filename })));

    yield* open;

    const raw = new Database(filename);

    raw.run(
      "INSERT INTO __drizzle_migrations (hash, created_at, name) VALUES ('', 0, '29990101000000_later')",
    );
    raw.close();

    assert.deepStrictEqual(
      yield* Effect.exit(open),
      Exit.die(
        new Error(
          "A newer goodbots changed this database (29990101000000_later), and this one can't read it. The database stays as it was. Run the newer goodbots again, or put back a copy from before the update.",
        ),
      ),
    );
  }),
);

it.effect("counts each change written with its activity, and not one refused", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;
    const threads = yield* ThreadStore.Service;
    const log = yield* ActivityLog.Service;

    const before = yield* Stream.runHead(log.follow);

    yield* Effect.flip(threads.add(older, byYou(2)));
    yield* projects.add(project, byYou(1));
    yield* threads.add(older, byYou(2));

    const after = yield* Stream.runHead(log.follow);

    assert.deepStrictEqual([before, after], [Option.some(0), Option.some(2)]);
  }).pipe(Effect.provide(database)),
);

/** The nth activity: `agentId` started a change without asking, `minutes` after noon. */
const startedUnasked = (n: number, agentId: AgentId, minutes: number) =>
  changeStartedUnasked(
    Thread.make({ ...newer, agentId }),
    {
      turnId: queued.id,
      call: { name: "send-mail", params: {} },
      by: RuledBy.cases.Default.make({}),
    },
    DateTime.add(noon, { minutes }),
    ActivityId.fromUuid(uuid(n)),
  );

it.effect(
  "counts what each agent started without asking you from a time on, and lists it alone",
  () =>
    Effect.gen(function* () {
      const log = yield* ActivityLog.Service;
      const mia = AgentId.make("mia");

      const [before, first, second, hers] = [
        startedUnasked(4, randal.id, -1),
        startedUnasked(5, randal.id, 0),
        startedUnasked(6, randal.id, 1),
        startedUnasked(7, mia, 1),
      ];

      yield* Effect.forEach([newerStarted, before, first, second, hers], log.record);

      const counts = yield* log.unaskedSince(noon);

      assert.sameDeepMembers(
        [...counts],
        [
          { actor: Actor.cases.Agent.make({ agentId: randal.id }), count: 2 },
          { actor: Actor.cases.Agent.make({ agentId: mia }), count: 1 },
        ],
      );
      assert.deepStrictEqual(yield* log.latest(2, "ChangeStartedUnasked"), [hers, second]);
    }).pipe(Effect.provide(database)),
);

it.effect("refuses to read a turn or approval row whose fields contradict its status", () =>
  Effect.gen(function* () {
    const folder = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "goodbots-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true })),
    );

    const stored = SqliteDatabase.layer({ filename: join(folder, "goodbots.sqlite") });
    const approvalId = ApprovalId.fromUuid(uuid(1));

    yield* Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const threads = yield* ThreadStore.Service;
      const approvals = yield* ApprovalStore.Service;

      yield* projects.add(project, byYou(1));
      yield* threads.add(older, byYou(2));
      yield* threads.queue(queued, message(0, "Book Sofi."));

      yield* approvals.request(
        Approval.make({
          id: approvalId,
          requester: Requester.cases.Outside.make({ client: "claude-code" }),
          call: { name: "Bash", params: { command: "git push" } },
          status: "pending",
          createdAt: noon,
        }),
        ActivityId.fromUuid(uuid(3)),
      );
    }).pipe(Effect.provide(stored));

    const raw = new Database(join(folder, "goodbots.sqlite"));

    // A failed turn with no failure, and an approved approval with no time it was decided.
    raw.run("UPDATE turn SET status = 'failed'");
    raw.run("UPDATE approval SET status = 'approved'");
    raw.close();

    const [turns, approval] = yield* Effect.gen(function* () {
      const threads = yield* ThreadStore.Service;
      const approvals = yield* ApprovalStore.Service;

      return [
        yield* Effect.exit(threads.turns(older.id)),
        yield* Effect.exit(approvals.get(approvalId)),
      ] as const;
    }).pipe(Effect.provide(stored));

    assert.isTrue(Exit.hasDies(turns));
    assert.isTrue(Exit.hasDies(approval));
  }),
);

it.effect("refuses a thread in a missing project and writes nothing", () =>
  Effect.gen(function* () {
    const threads = yield* ThreadStore.Service;
    const log = yield* ActivityLog.Service;

    const error = yield* Effect.flip(threads.add(older, byYou(2)));

    assert.strictEqual(error._tag, "ProjectNotFound");
    assert.deepStrictEqual(yield* threads.list, []);
    assert.deepStrictEqual(yield* log.latest(10), []);
  }).pipe(Effect.provide(database)),
);

it.effect(
  "renames one thread and records who named it, in its project, once per change; refuses a missing thread",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const threads = yield* ThreadStore.Service;
      const log = yield* ActivityLog.Service;
      const later = DateTime.add(noon, { minutes: 5 });

      yield* projects.add(project, byYou(1));
      yield* threads.add(older, byYou(2));
      yield* threads.add(newer, byYou(3));

      const renamed = yield* threads.rename(older.id, "Flights for Sofi and Juli", later, byYou(4));

      // The same title again is no change.
      yield* threads.rename(older.id, "Flights for Sofi and Juli", later, byYou(5));

      const missing = yield* Effect.flip(
        threads.rename(ThreadId.fromUuid(uuid(9)), "Gift", later, byYou(6)),
      );

      assert.deepStrictEqual(
        [renamed, yield* threads.get(older.id), yield* threads.get(newer.id), missing._tag],
        [
          Thread.make({ ...older, title: "Flights for Sofi and Juli", named: "you" }),
          Thread.make({ ...older, title: "Flights for Sofi and Juli", named: "you" }),
          newer,
          "ThreadNotFound",
        ],
      );
      assert.deepStrictEqual(
        Array.head(yield* log.latest(1)),
        Option.some(
          Activity.make({
            id: ActivityId.fromUuid(uuid(4)),
            actor: Actor.cases.You.make({}),
            action: Action.cases.ThreadNamed.make({
              threadId: older.id,
              title: "Flights for Sofi and Juli",
            }),
            projectId: project.id,
            createdAt: later,
          }),
        ),
      );
    }).pipe(Effect.provide(database)),
);

it.effect(
  "gives a thread a model's title only while its first message titles it: not after a model or you named it",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const threads = yield* ThreadStore.Service;
      const log = yield* ActivityLog.Service;
      const later = DateTime.add(noon, { minutes: 5 });

      yield* projects.add(project, byYou(1));
      yield* threads.add(older, byYou(2));
      yield* threads.add(newer, byYou(3));

      const first = yield* threads.name(older.id, "Sofi's flights", later, byRandal(4));
      const second = yield* threads.name(older.id, "Flights again", later, byRandal(5));
      const yours = yield* threads.name(newer.id, "A gift", later, byRandal(6));

      yield* threads.rename(older.id, "Rio", later, byYou(7));

      const afterYou = yield* threads.name(older.id, "Not this", later, byRandal(8));

      assert.deepStrictEqual(
        [first, second, yours, afterYou],
        [
          Option.some(Thread.make({ ...older, title: "Sofi's flights", named: "model" })),
          Option.none(),
          Option.none(),
          Option.none(),
        ],
      );
      assert.deepStrictEqual(
        [yield* threads.get(older.id), yield* threads.get(newer.id)],
        [Thread.make({ ...older, title: "Rio", named: "you" }), newer],
      );
      // One entry for the model's title and one for yours: a title refused records nothing.
      assert.deepStrictEqual(
        Array.map(yield* log.latest(2), ({ id, actor }) => [id, actor._tag]),
        [
          [ActivityId.fromUuid(uuid(7)), "You"],
          [ActivityId.fromUuid(uuid(4)), "Agent"],
        ],
      );
    }).pipe(Effect.provide(database)),
);

it.effect("makes a title yours when you save it as it is, and records nothing", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;
    const threads = yield* ThreadStore.Service;
    const log = yield* ActivityLog.Service;

    yield* projects.add(project, byYou(1));
    yield* threads.add(older, byYou(2));

    const kept = yield* threads.rename(older.id, older.title, noon, byYou(3));
    const after = yield* threads.name(older.id, "Sofi's flights", noon, byRandal(4));

    assert.deepStrictEqual(
      [kept, yield* threads.get(older.id), after],
      [
        Thread.make({ ...older, named: "you" }),
        Thread.make({ ...older, named: "you" }),
        Option.none(),
      ],
    );
    assert.deepStrictEqual(
      Array.map(yield* log.latest(1), ({ id }) => id),
      [ActivityId.fromUuid(uuid(2))],
    );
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

it.effect(
  "stores the versions a turn started and went on with, and drops the last when it goes on without one",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const threads = yield* ThreadStore.Service;
      const [first, second] = [CommitId.make("1".repeat(40)), CommitId.make("2".repeat(40))];

      yield* projects.add(project, byYou(1));
      yield* threads.add(older, byYou(2));
      yield* threads.queue(queued, message(1, "Book Sofi."));
      yield* threads.advance(queued.id, Event.cases.Start.make({ startedOn: first }));
      yield* threads.advance(queued.id, Event.cases.Wait.make({}));

      const resumed = yield* threads.advance(
        queued.id,
        Event.cases.Resume.make({ resumedOn: second }),
      );

      yield* threads.advance(queued.id, Event.cases.Wait.make({}));
      yield* threads.advance(queued.id, Event.cases.Resume.make({}));

      const [stored] = yield* threads.turns(older.id);

      assert.deepStrictEqual([resumed.startedOn, resumed.resumedOn], [first, second]);
      assert.deepStrictEqual([stored?.startedOn, stored?.resumedOn], [first, undefined]);
    }).pipe(Effect.provide(database)),
);

let runs = 0;

/** A queued turn in a thread of its own, for one run of a property: the runs share a database, as opening one is slow. */
const ownTurn = Effect.gen(function* () {
  const threads = yield* ThreadStore.Service;

  runs += 1;
  // Room for a thousand ids in each run.
  const first = runs * 1000;

  const thread = Thread.make({ ...newer, id: ThreadId.fromUuid(uuid(first)) });
  const turn = Turn.make({ ...queued, id: TurnId.fromUuid(uuid(first)), threadId: thread.id });

  /** The nth message of the turn. */
  const messageOf = (n: number) =>
    Message.make({ ...message(first + n, `Message ${n}`), threadId: thread.id, turnId: turn.id });

  yield* threads.add(thread, byYou(first));
  yield* threads.queue(turn, messageOf(0));

  return { turn, messageOf };
});

it.layer(database)((it) => {
  it.effect.prop(
    "returns a thread's messages oldest first, whatever order they arrive in",
    [Schema.UniqueArray(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 999 })))],
    ([arrival]) =>
      Effect.gen(function* () {
        const threads = yield* ThreadStore.Service;
        const { turn, messageOf } = yield* ownTurn;

        yield* Effect.forEach(arrival, (n) => threads.append(messageOf(n)));

        assert.deepStrictEqual(
          yield* threads.history(turn.threadId),
          Array.map([0, ...Array.sort(arrival, Number.Order)], messageOf),
        );
      }),
  );

  it.effect.prop(
    "moves a turn only as its rules allow, and refuses the rest without changing it",
    [Schema.Array(Event)],
    ([events]) =>
      Effect.gen(function* () {
        const threads = yield* ThreadStore.Service;
        const { turn, messageOf } = yield* ownTurn;

        let expected = turn.status;

        for (const event of events) {
          const moved = yield* Effect.result(threads.advance(turn.id, event));

          const allowed = next(expected, event);

          assert.deepStrictEqual(
            Result.map(moved, ({ status }) => status),
            Option.match(allowed, {
              onNone: () =>
                Result.fail(
                  new TurnConflict({ turnId: turn.id, status: expected, event: event._tag }),
                ),
              onSome: Result.succeed,
            }),
          );

          expected = Option.getOrElse(allowed, () => expected);
        }

        const [stored] = yield* threads.turns(turn.threadId);

        assert.strictEqual(stored?.status, expected);
        assert.deepStrictEqual(stored?.trigger, turn.trigger);
        assert.deepStrictEqual(yield* threads.history(turn.threadId), [messageOf(0)]);
      }),
  );
});

/** A page an agent had read. */
const origins = [
  Origin.cases.Page.make({ url: WebUrl.make("https://travel.example/sofi") }),
] as const;

/** The nth memory of a test, in `projectId` or global. */
const memoryOf = (n: number, text: string, projectId?: ProjectId) => {
  const global = { id: MemoryId.fromUuid(uuid(n)), text, createdAt: noon, updatedAt: noon };

  return Memory.make(projectId === undefined ? global : { ...global, projectId });
};

it.effect(
  "gives a thread its project's memories and the global ones, never another project's, and keeps each state a memory was in",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const memories = yield* MemoryStore.Service;
      const log = yield* ActivityLog.Service;
      const lima = Project.make({ ...project, id: ProjectId.fromUuid(uuid(2)), title: "Lima" });

      const source = { threadId: older.id, turnId: queued.id };

      const byRandal = { ...byYou(5), actor: Actor.cases.Agent.make({ agentId: randal.id }) };
      const inRio = Memory.make({ ...memoryOf(1, "Sofi flies from Lima.", project.id), origins });

      yield* projects.add(project, byYou(1));
      yield* projects.add(lima, byYou(2));
      yield* memories.remember(inRio, source, byRandal);
      yield* memories.remember(memoryOf(2, "Sofi is vegetarian."), undefined, byYou(6));
      yield* memories.remember(
        memoryOf(3, "The office closes at five.", lima.id),
        undefined,
        byYou(7),
      );

      const saved = yield* memories.readableIn(project.id);

      const nowhere = yield* Effect.flip(
        memories.remember(memoryOf(4, "Lost.", ProjectId.fromUuid(uuid(9))), undefined, byYou(8)),
      );

      const edited = yield* memories.edit(inRio.id, "Sofi flies from Cusco.", byYou(9));

      const texts = Effect.map(Array.map(({ text }: Memory) => text));

      assert.strictEqual(nowhere._tag, "ProjectNotFound");
      assert.deepStrictEqual(
        [edited.text, edited.projectId, edited.createdAt],
        ["Sofi flies from Cusco.", project.id, noon],
      );
      // The text you wrote over the agent's has none of its origins.
      assert.deepStrictEqual(
        Array.map(
          [...saved, ...(yield* memories.readableIn(project.id))],
          ({ origins }) => origins,
        ),
        [origins, undefined, undefined, undefined],
      );
      assert.deepStrictEqual(yield* texts(memories.readableIn(project.id)), [
        "Sofi flies from Cusco.",
        "Sofi is vegetarian.",
      ]);
      assert.deepStrictEqual(yield* texts(memories.readableIn(lima.id)), [
        "Sofi is vegetarian.",
        "The office closes at five.",
      ]);
      assert.deepStrictEqual(yield* texts(memories.readableIn(undefined)), ["Sofi is vegetarian."]);
      assert.deepStrictEqual(yield* texts(memories.list), [
        "Sofi flies from Cusco.",
        "Sofi is vegetarian.",
        "The office closes at five.",
      ]);
      // As each reads now, with who wrote that: the one you edited is yours, and keeps its place.
      assert.deepStrictEqual(
        Array.map(yield* memories.remembered, ({ text, projectId, author }) => [
          text,
          projectId,
          author._tag,
        ]),
        [
          ["The office closes at five.", lima.id, "You"],
          ["Sofi is vegetarian.", undefined, "You"],
          ["Sofi flies from Cusco.", project.id, "You"],
        ],
      );
      assert.deepStrictEqual(
        Array.map(yield* memories.versions(inRio.id), ({ createdAt: _, ...version }) => version),
        [
          {
            id: byYou(9).activityId,
            memoryId: inRio.id,
            projectId: project.id,
            text: "Sofi flies from Cusco.",
            author: Actor.cases.You.make({}),
          },
          {
            id: byRandal.activityId,
            memoryId: inRio.id,
            projectId: project.id,
            text: "Sofi flies from Lima.",
            origins,
            author: byRandal.actor,
            source,
          },
        ],
      );
      assert.deepStrictEqual(
        Array.map(Array.take(yield* log.latest(10), 4), ({ id, action, projectId }) => [
          id,
          action._tag,
          projectId,
        ]),
        [
          [byYou(9).activityId, "MemoryEdited", project.id],
          [byYou(7).activityId, "MemoryRemembered", lima.id],
          [byYou(6).activityId, "MemoryRemembered", undefined],
          [byRandal.activityId, "MemoryRemembered", project.id],
        ],
      );
    }).pipe(Effect.provide(database)),
);

it.effect(
  "keeps your word that a memory is correct beside its origins, once, until you take it back or its text changes",
  () =>
    Effect.gen(function* () {
      const memories = yield* MemoryStore.Service;
      const log = yield* ActivityLog.Service;
      const { id } = memoryOf(1, "Sofi flies from Lima.");

      const checks = Effect.map(
        memories.remembered,
        Array.map(({ origins, checkedAt }) => [origins, checkedAt !== undefined]),
      );

      yield* memories.remember(
        Memory.make({ ...memoryOf(1, "Sofi flies from Lima."), origins }),
        undefined,
        byYou(1),
      );

      const checked = yield* memories.check(id, true, byYou(2));
      const twice = yield* memories.check(id, true, byYou(3));
      const whileChecked = yield* checks;
      const unchecked = yield* memories.check(id, false, byYou(4));
      const whileUnchecked = yield* checks;

      yield* memories.check(id, true, byYou(5));

      const edited = yield* memories.edit(id, "Sofi drives.", byYou(6));

      assert.isDefined(checked.checkedAt);
      assert.deepStrictEqual(twice, checked);
      assert.deepStrictEqual(whileChecked, [[origins, true]]);
      assert.deepStrictEqual([unchecked.origins, unchecked.checkedAt], [origins, undefined]);
      assert.deepStrictEqual(whileUnchecked, [[origins, false]]);
      assert.deepStrictEqual(
        [edited, ...(yield* memories.list)].map(({ checkedAt }) => checkedAt),
        [undefined, undefined],
      );
      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ action }) => action._tag),
        ["MemoryEdited", "MemoryChecked", "MemoryUnchecked", "MemoryChecked", "MemoryRemembered"],
      );
    }).pipe(Effect.provide(database)),
);

it.effect("keeps who wrote a status last when you approve one written before that", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;

    const setAt = (hours: number, n: number) =>
      projects.setStatus(project.id, "Two booked.", undefined, byOutside(hours), activity(n));

    yield* projects.add(project, byYou(1));

    const first = yield* setAt(2, 2);
    const beforeFirst = yield* setAt(1, 3);
    const again = yield* setAt(4, 4);
    const beforeAgain = yield* setAt(3, 5);

    assert.deepStrictEqual(beforeFirst, first);
    assert.deepStrictEqual(again.statusWritten, { first: byOutside(2), again: byOutside(4) });
    assert.deepStrictEqual(beforeAgain, again);
  }).pipe(Effect.provide(database)),
);

it.effect("lists the threads whose last turn failed, whichever project they are in", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;
    const threads = yield* ThreadStore.Service;

    /** The nth turn, in `threadId`, started and then moved by `event`. */
    const run = Effect.fnUntraced(function* (n: number, threadId: ThreadId, event: Event) {
      const turn = Turn.make({ ...queued, id: TurnId.fromUuid(uuid(n)), threadId });

      yield* threads.queue(turn, { ...message(n, "Book Sofi."), threadId, turnId: turn.id });
      yield* threads.advance(turn.id, Event.cases.Start.make({}));
      yield* threads.advance(turn.id, event);
    });

    const fail = Event.cases.Fail.make({ reason: "unreachable" });

    yield* projects.add(project, byYou(1));
    yield* threads.add(older, byYou(2));
    yield* threads.add(newer, byYou(3));
    yield* run(1, newer.id, fail);
    yield* run(2, older.id, fail);

    const both = yield* threads.failed;

    yield* run(3, newer.id, Event.cases.Finish.make({}));

    assert.deepStrictEqual([both, yield* threads.failed], [[newer.id, older.id], [older.id]]);
  }).pipe(Effect.provide(database)),
);

it.effect("knows a status set at the same time as another for the same words", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.Service;
    const log = yield* ActivityLog.Service;

    yield* projects.add(project, byYou(1));

    yield* Effect.all(
      Array.map([2, 3], (n) =>
        projects.setStatus(project.id, "Two booked.", undefined, byOutside(n), activity(n)),
      ),
      { concurrency: "unbounded" },
    ).pipe(interleaved);

    assert.deepStrictEqual(
      Array.map(yield* log.latest(2), ({ action }) => action._tag),
      ["ProjectStatusSetAgain", "ProjectStatusSet"],
    );
  }).pipe(Effect.provide(database)),
);

it.effect(
  "keeps your word that a status is correct for the status you read alone, once, until you take it back or another is set",
  () =>
    Effect.gen(function* () {
      const projects = yield* ProjectStore.Service;
      const log = yield* ActivityLog.Service;

      yield* projects.add(project, byYou(1));
      yield* projects.setStatus(project.id, "Two booked.", origins, byOutside(1), activity(2));

      const checked = yield* projects.checkStatus(project.id, "Two booked.", true, byYou(3));
      const twice = yield* projects.checkStatus(project.id, "Two booked.", true, byYou(4));
      const unchecked = yield* projects.checkStatus(project.id, "Two booked.", false, byYou(5));

      yield* projects.checkStatus(project.id, "Two booked.", true, byYou(6));

      const repeated = yield* projects.setStatus(
        project.id,
        "Two booked.",
        undefined,
        byOutside(2),
        activity(7),
      );

      const kept = yield* projects.get(project.id);

      const set = yield* projects.setStatus(
        project.id,
        "All booked.",
        origins,
        byOutside(3),
        activity(9),
      );

      const late = yield* Effect.flip(
        projects.checkStatus(project.id, "Two booked.", true, byYou(8)),
      );

      assert.isDefined(checked.statusCheckedAt);
      assert.deepStrictEqual(checked.statusOrigins, origins);
      assert.deepStrictEqual(twice, checked);
      assert.isUndefined(unchecked.statusCheckedAt);
      // The same words set again are the ones you spoke of.
      assert.isDefined(repeated.statusCheckedAt);
      assert.deepStrictEqual(kept, repeated);
      assert.deepStrictEqual(repeated.statusOrigins, origins);
      assert.isUndefined(set.statusCheckedAt);
      assert.strictEqual(late._tag, "StatusChanged");
      assert.deepStrictEqual(yield* projects.list, [set]);
      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ action }) => action._tag),
        [
          "ProjectStatusSet",
          "ProjectStatusSetAgain",
          "ProjectStatusChecked",
          "ProjectStatusUnchecked",
          "ProjectStatusChecked",
          "ProjectStatusSet",
          "ProjectCreated",
        ],
      );
    }).pipe(Effect.provide(database)),
);

/** What a memory says. */
const textOf = ({ text }: Memory) => text;

it.effect(
  "hides a forgotten memory from threads with its text and versions kept, and brings it back",
  () =>
    Effect.gen(function* () {
      const memories = yield* MemoryStore.Service;
      const log = yield* ActivityLog.Service;
      const kept = memoryOf(1, "Sofi is vegetarian.");
      const flies = memoryOf(2, "Sofi flies from Lima.");
      const inRio = memoryOf(3, "The hotel is in Leblon.", project.id);

      yield* (yield* ProjectStore.Service).add(project, byYou(10));
      yield* memories.remember(kept, undefined, byYou(1));
      yield* memories.remember(flies, undefined, byYou(2));
      yield* memories.remember(inRio, undefined, byYou(11));
      yield* memories.forget(inRio.id, byYou(12));
      // A forgotten memory can be edited, and stays forgotten.
      yield* memories.edit(inRio.id, "The hotel is in Ipanema.", byYou(14));
      yield* memories.edit(flies.id, "Sofi flies from Cusco.", byYou(13));

      const inProject = yield* memories.readableIn(project.id);

      yield* TestClock.adjust("1 second");

      const forgotten = yield* memories.forget(flies.id, byYou(15));
      const twice = yield* memories.forget(flies.id, byYou(16));
      const hidden = yield* memories.readableIn(undefined);
      const all = yield* memories.list;
      const remembered = yield* memories.remembered;
      const toBringBack = yield* memories.forgotten;
      const states = yield* memories.versions(flies.id);
      const back = yield* memories.unforget(flies.id, byYou(17));
      const backTwice = yield* memories.unforget(flies.id, byYou(18));
      const read = yield* memories.readableIn(undefined);

      const missing = yield* Effect.flip(memories.unforget(MemoryId.fromUuid(uuid(9)), byYou(19)));

      assert.deepStrictEqual(
        [forgotten.text, forgotten.forgottenAt !== undefined],
        ["Sofi flies from Cusco.", true],
      );
      assert.deepStrictEqual(twice, forgotten);
      assert.deepStrictEqual(Array.map(inProject, textOf), [
        "Sofi is vegetarian.",
        "Sofi flies from Cusco.",
      ]);
      assert.deepStrictEqual(Array.map(hidden, textOf), ["Sofi is vegetarian."]);
      assert.deepStrictEqual(
        Array.map(all, ({ text, forgottenAt }) => [text, forgottenAt !== undefined]),
        [
          ["Sofi is vegetarian.", false],
          ["Sofi flies from Cusco.", true],
          ["The hotel is in Ipanema.", true],
        ],
      );
      assert.deepStrictEqual(
        Array.map(remembered, ({ text }) => text),
        ["Sofi is vegetarian."],
      );
      assert.deepStrictEqual(
        Array.map(toBringBack, ({ text }) => text),
        ["Sofi flies from Cusco.", "The hotel is in Ipanema."],
      );
      assert.deepStrictEqual(
        Array.map(states, ({ text }) => text),
        ["Sofi flies from Cusco.", "Sofi flies from Lima."],
      );
      assert.strictEqual(back.forgottenAt, undefined);
      assert.deepStrictEqual(backTwice, back);
      assert.deepStrictEqual(Array.map(read, textOf), [
        "Sofi is vegetarian.",
        "Sofi flies from Cusco.",
      ]);
      assert.strictEqual(missing._tag, "MemoryNotFound");
      // One entry each: a forget of a forgotten memory, or an unforget of one that isn't, records nothing.
      assert.deepStrictEqual(
        Array.map(Array.take(yield* log.latest(10), 2), ({ id, action }) => [id, action._tag]),
        [
          [byYou(17).activityId, "MemoryUnforgotten"],
          [byYou(15).activityId, "MemoryForgotten"],
        ],
      );
    }).pipe(Effect.provide(database)),
);

it.effect(
  "deletes a memory with every state it was in, forgotten or not, and leaves its words nowhere in the file",
  () =>
    Effect.gen(function* () {
      const folder = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "goodbots-"))),
        (path) => Effect.promise(() => rm(path, { recursive: true })),
      );

      const kept = memoryOf(1, "Sofi is vegetarian.");
      const secret = memoryOf(2, "The alarm code is 4417.");

      const { deleted, gone, decided, bytes, left, missing, logged } = yield* Effect.gen(
        function* () {
          const memories = yield* MemoryStore.Service;

          const approvals = yield* ApprovalStore.Service;

          const source = { threadId: older.id, turnId: queued.id };

          const byRandal = { ...byYou(2), actor: Actor.cases.Agent.make({ agentId: randal.id }) };

          // Randal asked you before it remembered each, as a rule you wrote makes it.
          const asked = yield* Effect.forEach([kept, secret], ({ text }, n) =>
            approvals.request(
              Approval.make({
                id: ApprovalId.fromUuid(uuid(n + 1)),
                requester: Requester.cases.Agent.make({
                  agentId: randal.id,
                  threadId: older.id,
                  turnId: queued.id,
                }),
                reason: `I'll remember: ${text}`,
                call: { name: "Remember", params: { text, scope: "global" }, callId: `call-${n}` },
                status: "pending",
                createdAt: noon,
              }),
              ActivityId.fromUuid(uuid(10 + n)),
            ),
          );

          yield* Effect.forEach(asked, ({ id }, n) =>
            approvals.decide(id, "approved", byYou(20 + n)),
          );
          yield* memories.remember(kept, undefined, byYou(1));
          yield* memories.remember(secret, source, byRandal);
          yield* memories.edit(secret.id, "The alarm code is 9902.", byYou(3));

          // One is deleted as it is, the other once forgotten.
          yield* memories.remember(memoryOf(3, "Juli pays."), undefined, byYou(27));
          yield* memories.delete(MemoryId.fromUuid(uuid(3)), byYou(28));
          yield* memories.forget(secret.id, byYou(29));

          const deleted = yield* memories.delete(secret.id, byYou(30));

          // Deleted once: a second delete and an edit find nothing, and record nothing.
          const gone = [
            yield* Effect.flip(memories.delete(secret.id, byYou(31))),
            yield* Effect.flip(memories.edit(secret.id, "The alarm code is 1234.", byYou(32))),
          ];

          // Read while the database is open, so the file beside it that holds the latest writes counts too.
          const files = yield* Effect.promise(() => readdir(folder));

          const bytes = yield* Effect.forEach(files, (file) =>
            Effect.promise(() => readFile(join(folder, file), "latin1")),
          );

          const decided = yield* Effect.forEach(asked, ({ id }) => approvals.get(id));

          return {
            deleted,
            gone,
            decided,
            bytes,
            left: yield* memories.list,
            missing: yield* Effect.flip(memories.versions(secret.id)),
            logged: yield* (yield* ActivityLog.Service).latest(1),
          };
        },
      ).pipe(Effect.provide(SqliteDatabase.layer({ filename: join(folder, "goodbots.sqlite") })));

      assert.strictEqual(deleted.text, "The alarm code is 9902.");
      assert.deepStrictEqual(left, [kept]);
      assert.strictEqual(missing._tag, "MemoryNotFound");
      assert.deepStrictEqual(
        Array.map(gone, ({ _tag }) => _tag),
        ["MemoryNotFound", "MemoryNotFound"],
      );
      assert.deepStrictEqual(
        Array.map(logged, ({ action }) => action),
        [Action.cases.MemoryDeleted.make({ memoryId: secret.id })],
      );
      // The approval that asked for the deleted memory keeps its decision, without the words.
      assert.deepStrictEqual(
        Array.map(decided, ({ call, reason, status, decidedAt }) => [
          call.params,
          reason,
          status,
          decidedAt !== undefined,
        ]),
        [
          [
            { text: "Sofi is vegetarian.", scope: "global" },
            "I'll remember: Sofi is vegetarian.",
            "approved",
            true,
          ],
          [{ text: "(deleted)", scope: "global" }, undefined, "approved", true],
        ],
      );
      assert.isFalse(Array.some(bytes, (text) => text.includes("alarm code")));
      assert.isTrue(Array.some(bytes, (text) => text.includes("Sofi is vegetarian.")));
    }),
);

it.effect("keeps nothing a tool answers of a file deleted while it was read", () =>
  Effect.gen(function* () {
    const threads = yield* ThreadStore.Service;
    const files = yield* FileStore.Service;
    const fileId = FileId.fromUuid(uuid(1));
    const codes = { name: "codes.txt", content: FileContent.cases.Text.make({ chars: 4 }) };
    const agent = Author.cases.Agent.make({ agentId: randal.id });

    const sent = Message.make({
      ...message(1, ""),
      parts: [{ type: "file", fileId, ...codes }],
    });

    const read = (n: number, name: string, params: Record<string, string | number>) =>
      Message.make({
        ...message(n, ""),
        author: agent,
        parts: [
          { type: "tool-call", id: "c1", name, params },
          { type: "tool-result", id: "c1", name, isFailure: false, result: "4417" },
        ],
        createdAt: DateTime.add(noon, { seconds: n }),
      });

    const first = read(2, "ReadFile", { file: fileId, from: 0 });

    yield* Effect.flatMap(ProjectStore.Service, (projects) => projects.add(project, byYou(1)));
    yield* threads.add(older, byYou(2));
    yield* files.add(
      StoredFile.make({ id: fileId, ...codes, size: 4, createdAt: noon }),
      new TextEncoder().encode("4417"),
      { pictures: [], text: "4417" },
    );
    yield* threads.queue(queued, sent);
    yield* files.delete(fileId, byYou(3));
    yield* threads.append(first);
    yield* threads.append(read(3, "ReadResult", { result: callIdIn(first.id, "c1"), from: 0 }));
    yield* threads.append(read(4, "ReadResult", { result: "another", from: 0 }));

    const results = Array.flatMap(yield* threads.history(older.id), ({ parts }) =>
      Array.filterMap(parts, (part) =>
        part.type === "tool-result" ? Result.succeed(part.result) : Result.failVoid,
      ),
    );

    const deleted = "[The user deleted this file.]";

    assert.deepStrictEqual(results, [deleted, deleted, "4417"]);
  }).pipe(Effect.provide(database)),
);
