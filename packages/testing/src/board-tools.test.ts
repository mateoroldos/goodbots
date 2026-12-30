import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { BoardTools } from "@goodbots/core/board-tools";
import { Links } from "@goodbots/core/links";
import { Projects } from "@goodbots/core/projects";
import { Steps } from "@goodbots/core/steps";
import { Tasks } from "@goodbots/core/tasks";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, Actor } from "@goodbots/domain/activity";
import { LinkNotFound } from "@goodbots/domain/link";
import { Origin } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import type { Thread } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { Array, Effect, Layer, Schema } from "effect";
import { OpenAiStructuredOutput, Tool } from "effect/ai";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { threadOf, uuid } from "./fixtures.ts";

const services = Layer.mergeAll(Links.layer, Tasks.layer, Projects.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto),
  ),
);

const you = Actor.cases.You.make({});

/** Calls a tool for the Board of `projectId`, in the turn of `thread`. */
const call = Effect.fnUntraced(function* (
  projectId: ProjectId,
  thread: Thread,
  name: string,
  params: Schema.JsonObject = {},
) {
  return yield* BoardTools.toolkit({ rules: undefined, install: {}, outside: false }).pipe(
    Effect.flatMap((toolkit) => Steps.callWith(toolkit)({ id: "call", name, params })),
    Effect.provide(BoardTools.handlers(projectId, thread, TurnId.fromUuid(thread.id.slice(4)))),
  );
});

const flights = { title: "Flights", url: "https://example.org/flights" };
const map = { title: "Map", url: "https://example.org/map" };

/** Trip to Rio, with an agent's thread in it that put the flights and the map on its Board. */
const rio = Effect.gen(function* () {
  const { id: projectId } = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
  const thread = yield* threadOf(1, { projectId });

  yield* call(projectId, thread, "AddLink", flights);
  yield* call(projectId, thread, "AddLink", map);

  const links = yield* Links.Service;

  const [first, second] = yield* links.list(projectId);

  assert.isDefined(first);
  assert.isDefined(second);

  return { projectId, thread, links, first, second };
});

it.effect("an agent puts links on its project's Board and takes them off", () =>
  Effect.gen(function* () {
    const { projectId, links, first, second } = yield* rio;

    const other = yield* threadOf(2, { projectId });

    assert.deepStrictEqual(
      Array.map([first, second], ({ title, url, changedIn }) => [title, url, changedIn]),
      [
        [flights.title, flights.url, TurnId.fromUuid(uuid(1))],
        [map.title, map.url, TurnId.fromUuid(uuid(1))],
      ],
    );

    yield* call(projectId, other, "RemoveLink", { id: first.id });

    assert.deepStrictEqual((yield* call(projectId, other, "ReadBoard")).result, {
      tasks: [],
      links: [{ id: second.id, ...map }],
      readOutside: false,
    });

    const [removed] = yield* links.list(projectId);

    assert.isDefined(removed?.removedAt);
    assert.strictEqual(removed?.changedIn, TurnId.fromUuid(uuid(2)));

    yield* links.bringBack(first.id, you);

    const { changedIn: _, ...asYours } = first;

    assert.deepStrictEqual(yield* links.list(projectId), [asYours, second]);
  }).pipe(Effect.provide(services)),
);

it.effect("a link the same turn added and removed is as if it never was", () =>
  Effect.gen(function* () {
    const { projectId, thread, links, first } = yield* rio;

    yield* call(projectId, thread, "RemoveLink", { id: first.id });

    const [removed] = yield* links.list(projectId);

    assert.isDefined(removed?.removedAt);
    assert.isUndefined(removed?.changedIn);
  }).pipe(Effect.provide(services)),
);

it.effect("records each change of a link once, in its project", () =>
  Effect.gen(function* () {
    const { projectId, links, first } = yield* rio;

    yield* links.bringBack(first.id, you);
    yield* links.remove(first.id, you);
    yield* links.remove(first.id, you);
    yield* links.bringBack(first.id, you);

    const entries = yield* (yield* ActivityLog.Service).latest(10, "LinkChanged");

    const { action, actor, projectId: place } = entries[0] ?? {};

    assert.deepStrictEqual(
      [action, actor, place],
      [
        Action.cases.LinkChanged.make({
          linkId: first.id,
          change: "broughtBack",
          title: "Flights",
        }),
        you,
        projectId,
      ],
    );
    assert.lengthOf(entries, 4);
  }).pipe(Effect.provide(services)),
);

it.effect("keeps an agent to the Board of its thread's project", () =>
  Effect.gen(function* () {
    const { links, projectId, first } = yield* rio;

    const lima = yield* (yield* Projects.Service).create({ title: "Lima" });
    const thread = yield* threadOf(2, { projectId: lima.id });

    const { isFailure, result } = yield* call(lima.id, thread, "RemoveLink", { id: first.id });

    assert.deepStrictEqual(
      [isFailure, result],
      [true, Schema.encodeSync(LinkNotFound)(new LinkNotFound({ linkId: first.id }))],
    );
    assert.deepStrictEqual((yield* call(lima.id, thread, "ReadBoard")).result, {
      tasks: [],
      links: [],
      readOutside: false,
    });
    assert.isUndefined((yield* links.list(projectId))[0]?.removedAt);
  }).pipe(Effect.provide(services)),
);

it.effect(
  "a link keeps the outside text its thread held, and marks who reads it on the Board",
  () =>
    Effect.gen(function* () {
      const { projectId, links, first, second } = yield* rio;

      const reader = yield* threadOf(2, { projectId, page: "Hello" });

      yield* call(projectId, reader, "AddLink", { ...map, title: "Hotel" });

      const added = (yield* links.list(projectId))[2];

      assert.deepStrictEqual(
        [first.origins, second.origins, added?.origins],
        [undefined, undefined, [Origin.cases.Tool.make({ name: "read-mail" })]],
      );

      const board = yield* call(projectId, yield* threadOf(3, { projectId }), "ReadBoard");

      assert.strictEqual(board.readOutside, true);
      assert.deepNestedPropertyVal(board.result, "links[2].fromOutside", true);
      assert.notNestedProperty(board.result, "links[1].fromOutside");
    }).pipe(Effect.provide(services)),
);

it.effect("fills a Board with 200 links at most, and counts none that is off it", () =>
  Effect.gen(function* () {
    const { projectId, thread, links, first } = yield* rio;

    yield* Effect.forEach(Array.range(3, 200), () =>
      links.add({ projectId, title: first.title, url: first.url }, you),
    );

    assert.isTrue((yield* call(projectId, thread, "AddLink", map)).isFailure);

    yield* links.remove(first.id, you);

    assert.isFalse((yield* call(projectId, thread, "AddLink", map)).isFailure);
  }).pipe(Effect.provide(services)),
);

/** Trip to Rio, with an agent's thread in it that put a task on its Board. */
const toBook = Effect.gen(function* () {
  const { id: projectId } = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
  const thread = yield* threadOf(1, { projectId });

  yield* call(projectId, thread, "AddTasks", { titles: ["Book the flights"] });

  const tasks = yield* Tasks.Service;

  const only = Effect.flatMap(tasks.list(projectId), (all) => Effect.fromOption(Array.head(all)));

  return { projectId, thread, tasks, only, added: yield* only };
});

it.effect(
  "an agent adds a task, changes what is given and takes it off, and you undo each turn",
  () =>
    Effect.gen(function* () {
      const { projectId, tasks, only, added } = yield* toBook;
      const { id } = added;

      const other = yield* threadOf(2, { projectId });
      const turnId = TurnId.fromUuid(uuid(2));

      assert.deepStrictEqual(
        [added.title, added.stage, added.undo],
        ["Book the flights", "todo", { turnId: TurnId.fromUuid(uuid(1)) }],
      );

      yield* call(projectId, other, "ChangeTask", { id, stage: "doing" });
      yield* call(projectId, other, "ChangeTask", { id, title: "Book all three", stage: "done" });
      yield* call(projectId, other, "RemoveTask", { id });

      const removed = yield* only;

      assert.isDefined(removed.removedAt);
      assert.deepStrictEqual(removed.undo, {
        turnId,
        to: { title: "Book the flights", stage: "todo" },
      });
      assert.deepStrictEqual((yield* call(projectId, other, "ReadBoard")).result, {
        tasks: [],
        links: [],
        readOutside: false,
      });

      assert.isTrue((yield* tasks.undo(id, turnId, you)).isUndone);

      const { undo: _, ...before } = added;

      assert.deepStrictEqual({ ...(yield* only), movedAt: before.movedAt }, before);
    }).pipe(Effect.provide(services)),
);

it.effect(
  "undoing the turn that added a task takes it off, whatever that turn did to it since",
  () =>
    Effect.gen(function* () {
      const { projectId, thread, tasks, only, added } = yield* toBook;

      yield* call(projectId, thread, "ChangeTask", { id: added.id, stage: "doing" });
      yield* tasks.undo(added.id, TurnId.fromUuid(uuid(1)), you);

      assert.isDefined((yield* only).removedAt);

      yield* tasks.bringBack(added.id, you);

      assert.deepStrictEqual(
        [(yield* only).stage, (yield* only).undo, (yield* only).removedAt],
        ["doing", undefined, undefined],
      );
    }).pipe(Effect.provide(services)),
);

it.effect("fills a Board with 200 tasks to do at most, and counts none that is done", () =>
  Effect.gen(function* () {
    const { projectId, thread, added } = yield* toBook;

    const titles = Array.makeBy(20, (n) => `Task ${n}`);

    yield* Effect.forEach(Array.range(1, 9), () => call(projectId, thread, "AddTasks", { titles }));

    assert.isTrue((yield* call(projectId, thread, "AddTasks", { titles })).isFailure);

    yield* call(projectId, thread, "ChangeTask", { id: added.id, stage: "done" });

    assert.isFalse((yield* call(projectId, thread, "AddTasks", { titles })).isFailure);
  }).pipe(Effect.provide(services)),
);

it.effect("leaves nothing to undo of a task its turn put back", () =>
  Effect.gen(function* () {
    const { projectId, only, added } = yield* toBook;
    const { id } = added;

    const other = yield* threadOf(2, { projectId });

    yield* call(projectId, other, "ChangeTask", { id, stage: "doing", title: "Book all three" });
    yield* call(projectId, other, "ChangeTask", { id, stage: "todo", title: added.title });

    assert.isUndefined((yield* only).undo);
  }).pipe(Effect.provide(services)),
);

it.effect("leaves nothing to undo of a task you changed since", () =>
  Effect.gen(function* () {
    const { tasks, only, added } = yield* toBook;

    yield* tasks.move(added.id, "done", you);

    const { task, isUndone } = yield* tasks.undo(added.id, TurnId.fromUuid(uuid(1)), you);

    assert.isFalse(isUndone);
    assert.deepStrictEqual(yield* only, task);
    assert.deepStrictEqual([task.stage, task.removedAt], ["done", undefined]);
  }).pipe(Effect.provide(services)),
);

it.effect("a task's words keep the outside text its writer had read, until you write them", () =>
  Effect.gen(function* () {
    const { projectId, tasks, only, added } = yield* toBook;

    const reader = yield* threadOf(2, { projectId, page: "Hello" });

    yield* call(projectId, reader, "ChangeTask", { id: added.id, stage: "doing" });

    const moved = yield* only;

    yield* call(projectId, reader, "ChangeTask", { id: added.id, title: "Book the bus" });

    const renamed = yield* only;

    yield* tasks.rename(added.id, { title: "Book both" }, you);

    assert.deepStrictEqual(
      Array.map([moved, renamed, yield* only], ({ origins }) => origins),
      [undefined, [Origin.cases.Tool.make({ name: "read-mail" })], undefined],
    );
  }).pipe(Effect.provide(services)),
);

it.effect("records a task's changes with its title and stage, and none when nothing changed", () =>
  Effect.gen(function* () {
    const { tasks, added } = yield* toBook;

    yield* tasks.move(added.id, "done", you);
    yield* tasks.move(added.id, "done", you);
    yield* tasks.rename(added.id, { title: "Book all three" }, you);

    const entries = yield* (yield* ActivityLog.Service).latest(10, "TaskChanged");

    const change = { taskId: added.id, stage: "done", title: "Book all three" } as const;

    assert.deepStrictEqual(
      Array.map(entries, ({ action }) => action),
      [
        Action.cases.TaskChanged.make({ ...change, change: "renamed" }),
        Action.cases.TaskChanged.make({ ...change, change: "moved", title: "Book the flights" }),
        Action.cases.TaskChanged.make({
          ...change,
          change: "added",
          title: "Book the flights",
          stage: "todo",
        }),
      ],
    );
  }).pipe(Effect.provide(services)),
);

it.effect("keeps an agent to the tasks of its thread's project", () =>
  Effect.gen(function* () {
    const { only, added } = yield* toBook;

    const lima = yield* (yield* Projects.Service).create({ title: "Lima" });
    const thread = yield* threadOf(2, { projectId: lima.id });

    for (const name of ["ChangeTask", "RemoveTask"]) {
      const { isFailure } = yield* call(lima.id, thread, name, { id: added.id, stage: "done" });

      assert.isTrue(isFailure);
    }

    assert.deepStrictEqual(yield* only, added);
  }).pipe(Effect.provide(services)),
);

it.effect("reads every task to do, and the 20 done last, the last first", () =>
  Effect.gen(function* () {
    const { projectId, thread, tasks, added } = yield* toBook;

    yield* Effect.forEach(
      Array.range(1, 21),
      (n) =>
        Effect.gen(function* () {
          const { id } = yield* tasks.add({ projectId, title: `Done ${n}` }, you);

          yield* TestClock.adjust("1 minute");
          yield* tasks.move(id, "done", you);
        }),
      { discard: true },
    );

    const { result } = yield* call(projectId, thread, "ReadBoard");

    assert.nestedPropertyVal(result, "tasks[0].title", added.title);
    assert.nestedPropertyVal(result, "tasks[1].title", "Done 21");
    assert.nestedPropertyVal(result, "tasks[20].title", "Done 2");
    assert.notNestedProperty(result, "tasks[21]");
    assert.nestedPropertyVal(result, "moreDone", 1);
  }).pipe(Effect.provide(services)),
);

it("sends a strict provider the titles of new tasks as a plain list", () => {
  const schema = Tool.getJsonSchema(BoardTools.AddTasks, {
    transformer: OpenAiStructuredOutput.toCodecOpenAI,
  });

  assert.notInclude(JSON.stringify(schema), "__rest__");
});

it.effect("refuses a change that gives nothing, such as a stage under another name", () =>
  Effect.gen(function* () {
    const { projectId, thread, only, added } = yield* toBook;

    const slip = yield* call(projectId, thread, "ChangeTask", { id: added.id, status: "done" });

    assert.isTrue(slip.isFailure);
    assert.include(JSON.stringify(slip.result), "Nothing changed");
    assert.deepStrictEqual(yield* only, added);
  }).pipe(Effect.provide(services)),
);

it.effect("a task added after outside text is marked for who reads it", () =>
  Effect.gen(function* () {
    const { projectId } = yield* toBook;

    const reader = yield* threadOf(2, { projectId, page: "Hello" });

    yield* call(projectId, reader, "AddTasks", { titles: ["Book the bus"] });

    const board = yield* call(projectId, yield* threadOf(3, { projectId }), "ReadBoard");

    assert.isTrue(board.readOutside);
    assert.notNestedProperty(board.result, "tasks[0].fromOutside");
    assert.nestedPropertyVal(board.result, "tasks[1].fromOutside", true);
  }).pipe(Effect.provide(services)),
);

it.effect("undoing another title gives back the mark of the one before, or none", () =>
  Effect.gen(function* () {
    const { projectId, tasks, only, added } = yield* toBook;
    const { id } = added;

    const reader = yield* threadOf(2, { projectId, page: "Hello" });
    const other = yield* threadOf(3, { projectId });

    yield* call(projectId, reader, "ChangeTask", { id, title: "Book the bus" });
    yield* tasks.undo(id, TurnId.fromUuid(uuid(2)), you);

    const unmarked = yield* only;

    yield* call(projectId, reader, "ChangeTask", { id, title: "Book the bus" });
    yield* call(projectId, other, "ChangeTask", { id, title: "Book both" });
    yield* tasks.undo(id, TurnId.fromUuid(uuid(3)), you);

    const marked = yield* only;

    assert.deepStrictEqual(
      [unmarked.origins, marked.title, marked.origins],
      [undefined, "Book the bus", [Origin.cases.Tool.make({ name: "read-mail" })]],
    );
  }).pipe(Effect.provide(services)),
);
