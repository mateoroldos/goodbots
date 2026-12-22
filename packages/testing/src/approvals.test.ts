import { assert, it } from "@effect/vitest";
import { ApprovalStore } from "@goodbots/core/approval-store";
import { Approvals } from "@goodbots/core/approvals";
import { Actor } from "@goodbots/domain/activity";
import { Requester } from "@goodbots/domain/approval";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Array, Deferred, Effect, Fiber, Latch, Layer, Queue, Stream } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { approvals, randal, uuid, waitingLists } from "./fixtures.ts";

it.effect("lets a requester wait on an approval until you decide it, then ends", () =>
  Effect.gen(function* () {
    const service = yield* Approvals.Service;
    const seen = yield* Deferred.make<void>();

    const approval = yield* service.request({
      requester: Requester.cases.Agent.make({
        agentId: randal.id,
        threadId: ThreadId.make(`thr_${uuid(1)}`),
        turnId: TurnId.make(`trn_${uuid(1)}`),
      }),
      call: { name: "SendEmail", params: { to: "sofi@example.com" } },
      reason: "Send Sofi the flight times.",
    });

    const waiting = yield* service.watch(approval.id).pipe(
      Stream.tap(() => Deferred.succeed(seen, undefined)),
      Stream.runCollect,
      Effect.forkChild,
    );

    yield* Deferred.await(seen);

    yield* service.decide(approval.id, "denied", Actor.cases.You.make({}));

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
        requester: Requester.cases.Agent.make({
          agentId: randal.id,
          threadId: ThreadId.make(`thr_${uuid(1)}`),
          turnId: TurnId.make(`trn_${uuid(1)}`),
        }),
        call: { name: "SendEmail", params: { to: "sofi@example.com" } },
      });

      const waiting = yield* service.watch(approval.id).pipe(
        Stream.tap(() => Deferred.succeed(seen, undefined)),
        Stream.runCollect,
        Effect.forkChild,
      );

      yield* Deferred.await(seen);

      const deciding = yield* Effect.forkChild(
        service.decide(approval.id, "approved", Actor.cases.You.make({})),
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

it.effect(
  "moves the activity count with each request and decision, so a reader of what waits reads it again",
  () =>
    Effect.gen(function* () {
      const service = yield* Approvals.Service;
      const lists = yield* Queue.unbounded<ReadonlyArray<string>>();

      yield* waitingLists.pipe(
        Stream.runForEach((pending) =>
          Queue.offer(
            lists,
            Array.map(pending, ({ call }) => call.name),
          ),
        ),
        Effect.forkChild,
      );

      const empty = yield* Queue.take(lists);

      const approval = yield* service.request({
        requester: Requester.cases.Agent.make({
          agentId: randal.id,
          threadId: ThreadId.make(`thr_${uuid(1)}`),
          turnId: TurnId.make(`trn_${uuid(1)}`),
        }),
        call: { name: "SendEmail", params: {} },
      });

      const asked = yield* Queue.take(lists);

      yield* service.decide(approval.id, "approved", Actor.cases.You.make({}));

      const decided = yield* Queue.take(lists);

      assert.deepStrictEqual([empty, asked, decided], [[], ["SendEmail"], []]);
    }).pipe(Effect.provide(approvals)),
);
