import { assert, it } from "@effect/vitest";
import { Held } from "@goodbots/core/held";
import { Projects } from "@goodbots/core/projects";
import { ScheduleTools } from "@goodbots/core/schedule-tools";
import { Schedules } from "@goodbots/core/schedules";
import { Steps } from "@goodbots/core/steps";
import { ThreadStore } from "@goodbots/core/thread-store";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { Origin } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import { ScheduleNotFound } from "@goodbots/domain/schedule";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Effect, Layer, Option, Schema } from "effect";
import { OpenAiStructuredOutput, Tool } from "effect/ai";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { noon, randal, uuid } from "./fixtures.ts";

const services = Layer.mergeAll(Schedules.layer, Projects.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto),
  ),
);

const you = Actor.cases.You.make({});

const madrid = DateTime.zoneMakeNamedUnsafe("Europe/Madrid");

const mornings = { days: ["monday"], times: ["07:00"] };

const trip = { title: "Trip check", ask: "Check my trip.", when: mornings };

/** Stores the `n`th thread, of `agentId`, whose one turn has the messages you wrote and what a page said. */
const threadOf = Effect.fnUntraced(function* (
  n: number,
  {
    agentId = randal.id,
    projectId,
    wrote = "Hi",
    page,
    tool = "read-mail",
  }: {
    readonly agentId?: AgentId;
    readonly projectId?: ProjectId;
    readonly wrote?: string;
    readonly page?: string;
    readonly tool?: string;
  } = {},
) {
  const store = yield* ThreadStore.Service;
  const turnId = TurnId.fromUuid(uuid(n));

  const thread = Thread.make({
    id: ThreadId.fromUuid(uuid(n)),
    agentId,
    title: "Trip",
    named: "you",
    createdAt: noon,
    ...(projectId !== undefined && { projectId }),
  });

  const message = { threadId: thread.id, turnId, createdAt: noon };

  yield* store.add(thread, { activityId: ActivityId.fromUuid(uuid(n)), actor: you });
  yield* store.queue(
    Turn.make({
      id: turnId,
      threadId: thread.id,
      trigger: Trigger.cases.You.make({}),
      status: "queued",
      createdAt: noon,
      updatedAt: noon,
    }),
    Message.make({
      ...message,
      id: MessageId.fromUuid(uuid(n)),
      author: Author.cases.You.make({}),
      parts: [{ type: "text", text: wrote }],
    }),
  );

  yield* store.advance(turnId, Event.cases.Start.make({}));

  if (page !== undefined) {
    yield* store.append(
      Message.make({
        ...message,
        id: MessageId.fromUuid(uuid(n + 4)),
        author: Author.cases.Agent.make({ agentId }),
        parts: [
          { type: "tool-call", id: "a", name: tool, params: {} },
          {
            type: "tool-result",
            id: "a",
            name: tool,
            isFailure: false,
            result: page,
            readOutside: true,
          },
        ],
      }),
    );
  }

  return thread;
});

/** Calls a schedule tool in `thread`, where goodbots takes `zone` for yours. */
const call = Effect.fnUntraced(function* (
  thread: Thread,
  name: string,
  params: Schema.JsonObject = {},
  zone: Option.Option<DateTime.TimeZone.Named> = Option.some(madrid),
) {
  const held = Held.of(yield* (yield* ThreadStore.Service).history(thread.id));

  return yield* ScheduleTools.toolkit({ rules: undefined, install: {}, outside: false }).pipe(
    Effect.flatMap((toolkit) => Steps.callWith(toolkit)({ id: "call", name, params })),
    Effect.provide(
      ScheduleTools.handlers({ zone }, held, thread, TurnId.fromUuid(thread.id.slice(4))),
    ),
  );
});

const encodeNotFound = Schema.encodeSync(ScheduleNotFound);

const only = Effect.gen(function* () {
  const all = yield* (yield* Schedules.Service).list;

  return yield* Effect.fromOption(Array.head(all));
});

it.effect("adds a schedule in the thread's project, changes what is given and ends it", () =>
  Effect.gen(function* () {
    const rio = yield* (yield* Projects.Service).create({ title: "Trip to Rio" });
    const thread = yield* threadOf(1, { projectId: rio.id });

    yield* call(thread, "AddSchedule", trip);

    const added = yield* only;

    assert.deepStrictEqual(
      [added.projectId, added.ask, DateTime.zoneToString(added.zone), added.undo],
      [rio.id, "Check my trip.", "Europe/Madrid", { turnId: TurnId.fromUuid(uuid(1)) }],
    );

    yield* call(thread, "ChangeSchedule", {
      id: added.id,
      when: { days: ["friday"], times: ["09:00"] },
    });

    const changed = yield* only;

    assert.deepStrictEqual(
      [changed.title, changed.ask, changed.when],
      ["Trip check", "Check my trip.", { days: ["friday"], times: ["09:00"] }],
    );

    yield* call(thread, "EndSchedule", { id: added.id });

    const ended = yield* only;

    assert.isDefined(ended.endedAt);
    assert.isTrue(
      (yield* call(thread, "ChangeSchedule", { id: added.id, title: "Rio" })).isFailure,
    );
    assert.deepStrictEqual(yield* only, ended);
    assert.deepStrictEqual((yield* call(thread, "ListSchedules")).result, {
      schedules: [],
      readOutside: false,
    });
  }).pipe(Effect.provide(services)),
);

it.effect("keeps a wait as a date in your zone, and says what time it is when a date is past", () =>
  Effect.gen(function* () {
    const thread = yield* threadOf(1);

    yield* TestClock.setTime(DateTime.toEpochMillis(noon));

    const { result } = yield* call(thread, "AddSchedule", { ...trip, when: { inMinutes: 20 } });
    const { id, when } = yield* only;

    assert.deepStrictEqual(when, { date: "2026-12-11", time: "13:20" });
    assert.deepStrictEqual(result, {
      id,
      zone: "Europe/Madrid",
      isPaused: false,
      next: "Friday, 11 December 2026 at 13:20",
    });

    const past = { date: "2026-12-11", time: "13:00" };

    for (const refused of [
      yield* call(thread, "AddSchedule", { ...trip, when: past }),
      yield* call(thread, "ChangeSchedule", { id, when: past }),
    ]) {
      assert.isTrue(refused.isFailure);
      assert.include(
        JSON.stringify(refused.result),
        "It is now Friday, 11 December 2026 at 13:00, in Europe/Madrid.",
      );
    }

    assert.deepStrictEqual((yield* only).when, when);
  }).pipe(Effect.provide(services)),
);

it.effect("keeps nothing that runs more often than every 5 minutes, and says so", () =>
  Effect.gen(function* () {
    const thread = yield* threadOf(1);

    const every = (everyMinutes: number) =>
      call(thread, "AddSchedule", { ...trip, when: { everyMinutes } });

    const { isFailure, result } = yield* every(1);

    assert.isTrue(isFailure);
    assert.include(JSON.stringify(result), "offer every 5 minutes instead");
    assert.isFalse((yield* every(5)).isFailure);
    assert.deepStrictEqual((yield* only).when, { everyMinutes: 5 });
  }).pipe(Effect.provide(services)),
);

it.effect("tells the agent that a schedule it changes is paused", () =>
  Effect.gen(function* () {
    const thread = yield* threadOf(1);

    yield* call(thread, "AddSchedule", trip);

    const { id } = yield* only;

    yield* (yield* Schedules.Service).pause(id, you);

    assert.deepStrictEqual((yield* call(thread, "ChangeSchedule", { id, title: "Rio" })).result, {
      id,
      zone: "Europe/Madrid",
      isPaused: true,
    });
  }).pipe(Effect.provide(services)),
);

it.effect("keeps an agent to its own schedules", () =>
  Effect.gen(function* () {
    const thread = yield* threadOf(1);
    const nina = yield* threadOf(2, { agentId: AgentId.make("nina") });

    yield* call(thread, "AddSchedule", trip);

    const { id } = yield* only;

    assert.deepStrictEqual((yield* call(nina, "ListSchedules")).result, {
      schedules: [],
      readOutside: false,
    });

    for (const name of ["ChangeSchedule", "EndSchedule"]) {
      const { isFailure, result } = yield* call(nina, name, { id });

      assert.deepStrictEqual(
        [isFailure, result],
        [true, encodeNotFound(new ScheduleNotFound({ scheduleId: id }))],
      );
    }
  }).pipe(Effect.provide(services)),
);

it("sends a strict provider plain lists, and what each kind and the zone are for", () => {
  const schema = JSON.stringify(
    Tool.getJsonSchema(ScheduleTools.AddSchedule, {
      transformer: OpenAiStructuredOutput.toCodecOpenAI,
    }),
  );

  assert.notInclude(schema, "__rest__");
  assert.include(schema, "Leave it out unless the user names one.");
  assert.include(schema, "Every week at those days");
  assert.include(schema, "60 for every hour");
  assert.include(schema, "on the month's last day");
  assert.include(schema, "in 20 minutes");
});

it.effect("asks for your time zone when goodbots can't tell it, unless you gave a wait", () =>
  Effect.gen(function* () {
    const thread = yield* threadOf(1);

    const refused = yield* call(thread, "AddSchedule", trip, Option.none());

    assert.include(JSON.stringify(refused.result), "Ask which one they are in");

    const lima = { ...trip, zone: "America/Lima" };

    assert.isFalse((yield* call(thread, "AddSchedule", lima, Option.none())).isFailure);

    const waits = yield* Effect.forEach([{ inMinutes: 20 }, { everyMinutes: 60 }], (when) =>
      call(thread, "AddSchedule", { ...trip, when }, Option.none()),
    );

    assert.isFalse(Array.some(waits, ({ isFailure }) => isFailure));
  }).pipe(Effect.provide(services)),
);

it.effect("puts an address in an ask only when you or a search gave it", () =>
  Effect.gen(function* () {
    const thread = yield* threadOf(1, {
      wrote: "Watch https://fares.example/rio",
      page: "Better: https://page.example/a",
    });

    const refusals = yield* Effect.forEach(
      ["https://page.example/a", "https://fares.example/other", "https://fares.example/rio"],
      (url) =>
        Effect.map(
          call(thread, "AddSchedule", { ...trip, ask: `Read ${url}` }),
          ({ isFailure }) => isFailure,
        ),
    );

    assert.deepStrictEqual(refusals, [true, true, false]);

    const searcher = yield* threadOf(3, {
      tool: "WebSearch",
      page: "<<<web 0a1b2c3d>>>\n1. [Air](https://air.example/)\n<<<end web 0a1b2c3d>>>",
    });

    const found = { ...trip, ask: "Read https://air.example/" };

    assert.isFalse((yield* call(searcher, "AddSchedule", found)).isFailure);

    // Another thread keeps the address the ask has, which you gave.
    const { id } = yield* only;
    const ask = "Read https://fares.example/rio and say the price";

    assert.isFalse((yield* call(yield* threadOf(2), "ChangeSchedule", { id, ask })).isFailure);
  }).pipe(Effect.provide(services)),
);

it.effect(
  "carries the outside text a thread read to the schedule, and to a thread that lists it",
  () =>
    Effect.gen(function* () {
      const reader = yield* threadOf(1, { page: "Hello" });
      const other = yield* threadOf(2);
      const origins = [Origin.cases.Tool.make({ name: "read-mail" })] as const;

      yield* call(other, "AddSchedule", trip);

      const clean = yield* call(other, "ListSchedules");

      const { id } = yield* only;

      // A new time puts no word of the thread's in it.
      yield* call(reader, "ChangeSchedule", { id, when: { days: ["friday"], times: ["09:00"] } });

      const retimed = yield* only;

      yield* call(reader, "ChangeSchedule", { id, title: "Trip" });

      const retitled = yield* only;

      // Its ask, from before, may still repeat what the title's thread read.
      yield* call(other, "ChangeSchedule", { id, ask: "Check my trip twice." });

      const kept = yield* only;
      const marked = yield* call(other, "ListSchedules");

      yield* call(other, "ChangeSchedule", { id, title: "Rio", ask: "Check my trip." });

      assert.deepStrictEqual(
        Array.map([retimed, retitled, kept, yield* only], (schedule) => schedule.origins),
        [undefined, origins, origins, undefined],
      );
      assert.deepStrictEqual(
        Array.map([clean, marked], ({ readOutside }) => readOutside),
        [undefined, true],
      );
    }).pipe(Effect.provide(services)),
);
