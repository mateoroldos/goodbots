import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { BoardTools } from "@goodbots/core/board-tools";
import { Links } from "@goodbots/core/links";
import { Projects } from "@goodbots/core/projects";
import { Steps } from "@goodbots/core/steps";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, Actor } from "@goodbots/domain/activity";
import { LinkNotFound } from "@goodbots/domain/link";
import { Origin } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import type { Thread } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { Array, Effect, Layer, Schema } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { threadOf, uuid } from "./fixtures.ts";

const services = Layer.mergeAll(Links.layer, Projects.layer).pipe(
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
