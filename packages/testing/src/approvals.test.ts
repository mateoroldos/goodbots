import { assert, it } from "@effect/vitest";
import { ApprovalStore } from "@goodbots/core/approval-store";
import { Approvals } from "@goodbots/core/approvals";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { Requester } from "@goodbots/domain/approval";
import { Array, Deferred, Effect, Fiber, Latch, Layer, Stream } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { randal, uuid } from "./fixtures.ts";

const approvals = Approvals.layer.pipe(
  Layer.provide([SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto]),
);

it.effect("lets a requester wait on an approval until you decide it, then ends", () =>
  Effect.gen(function* () {
    const service = yield* Approvals.Service;
    const seen = yield* Deferred.make<void>();

    const approval = yield* service.request({
      requester: Requester.cases.Agent.make({ agentId: randal.id }),
      call: { name: "SendEmail", params: { to: "sofi@example.com" } },
      reason: "Send Sofi the flight times.",
    });

    const waiting = yield* service.watch(approval.id).pipe(
      Stream.tap(() => Deferred.succeed(seen, undefined)),
      Stream.runCollect,
      Effect.forkChild,
    );

    yield* Deferred.await(seen);

    yield* service.decide(approval.id, "denied", {
      activityId: ActivityId.fromUuid(uuid(1)),
      actor: Actor.cases.You.make({}),
    });

    const statuses = Array.map(yield* Fiber.join(waiting), ({ status }) => status);

    assert.deepStrictEqual(statuses, ["pending", "denied"]);
  }).pipe(Effect.provide(approvals)),
);

/** Opens once a decision is stored, before Approvals goes on. */
const stored = Latch.makeUnsafe();

/** The real store, which pauses after storing a decision so a test can end its request right there. */
const pausing = Layer.effect(
  ApprovalStore.Service,
  Effect.map(ApprovalStore.Service, (store) =>
    ApprovalStore.Service.of({
      ...store,
      decide: (...args) =>
        store.decide(...args).pipe(Effect.tap(() => Effect.andThen(stored.open, Effect.yieldNow))),
    }),
  ),
);

it.effect(
  "wakes the requester even when the decision's request ends right after it is stored",
  () =>
    Effect.gen(function* () {
      const service = yield* Approvals.Service;
      const seen = yield* Deferred.make<void>();

      const approval = yield* service.request({
        requester: Requester.cases.Agent.make({ agentId: randal.id }),
        call: { name: "SendEmail", params: { to: "sofi@example.com" } },
      });

      const waiting = yield* service.watch(approval.id).pipe(
        Stream.tap(() => Deferred.succeed(seen, undefined)),
        Stream.runCollect,
        Effect.forkChild,
      );

      yield* Deferred.await(seen);

      const deciding = yield* Effect.forkChild(
        service.decide(approval.id, "approved", {
          activityId: ActivityId.fromUuid(uuid(1)),
          actor: Actor.cases.You.make({}),
        }),
      );

      yield* stored.await;
      yield* Fiber.interrupt(deciding);

      const statuses = Array.map(yield* Fiber.join(waiting), ({ status }) => status);

      assert.deepStrictEqual(statuses, ["pending", "approved"]);
    }).pipe(
      Effect.provide(
        Approvals.layer.pipe(
          Layer.provide(pausing),
          Layer.provide([SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto]),
        ),
      ),
    ),
);
