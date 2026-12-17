import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Projects } from "@goodbots/core/projects";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, Actor } from "@goodbots/domain/activity";
import { Array, Effect, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";

const projectsLayer = Projects.layer.pipe(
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
