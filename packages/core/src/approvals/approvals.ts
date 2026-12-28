import type { Actor } from "@goodbots/domain/activity";
import { ActivityId } from "@goodbots/domain/activity";
import type {
  ApprovalConflict,
  ApprovalId,
  ApprovalNotFound,
  CallIdTaken,
  Decision,
  Requester,
  ToolCall,
} from "@goodbots/domain/approval";
import { Approval, ApprovalId as ApprovalIds } from "@goodbots/domain/approval";
import type { AllGiven } from "@goodbots/domain/given";
import type { Origins } from "@goodbots/domain/origin";
import type { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import type { RuledBy } from "@goodbots/domain/rule";
import { Context, DateTime, Effect, Layer, PubSub, Stream } from "effect";
import type { Scope } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ApprovalStore } from "./approval-store.ts";

/**
 * What a requester asks for: the exact call, and optionally the project it acts in, why, what made it ask, and the
 * outside text its thread had read, or been given behind a memory or a status.
 */
export interface Request {
  readonly requester: Requester;
  readonly call: ToolCall;
  readonly projectId?: ProjectId;
  readonly reason?: string;
  readonly ruledBy?: RuledBy;
  readonly read?: Origins;
  readonly given?: AllGiven;
}

/** Actions waiting on you, from your agents or any other. One never expires, and is decided once. */
export interface Interface {
  /** Asking for the same call twice, by its call id, answers the first approval; another call under that id fails. */
  readonly request: (request: Request) => Effect.Effect<Approval, ProjectNotFound | CallIdTaken>;
  /** Records `actor` as who decided, in the approval's activity. */
  readonly decide: (
    approvalId: ApprovalId,
    decision: Decision,
    actor: Actor,
  ) => Effect.Effect<Approval, ApprovalNotFound | ApprovalConflict>;
  readonly get: (approvalId: ApprovalId) => Effect.Effect<Approval, ApprovalNotFound>;
  /** Oldest first. Each one asked or decided is activity, so `ActivityLog.follow` tells when to read them again. */
  readonly pending: Effect.Effect<ReadonlyArray<Approval>>;
  /** The approval as stored now, then again once it is decided, so a requester can wait on it for as long as it likes. */
  readonly watch: (approvalId: ApprovalId) => Stream.Stream<Approval, ApprovalNotFound>;
  /** Every approval `requester` asked for, in any status, oldest first. */
  readonly requestedBy: (requester: Requester) => Effect.Effect<ReadonlyArray<Approval>>;
  /** Subscribes now: the stream holds each approval as you decide it, from then on, until the scope closes. */
  readonly decisions: Effect.Effect<Stream.Stream<Approval>, never, Scope.Scope>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Approvals") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ApprovalStore.Service;
    const random = yield* SecureRandom;
    const decided = yield* Effect.acquireRelease(PubSub.unbounded<Approval>(), PubSub.shutdown);

    const request = Effect.fn("Approvals.request")(function* ({
      requester,
      call,
      ...rest
    }: Request) {
      const approval = Approval.make({
        id: ApprovalIds.fromUuid(yield* random.uuidV7()),
        requester,
        call,
        ...rest,
        status: "pending",
        createdAt: yield* DateTime.now,
      });

      return yield* store.request(approval, ActivityId.fromUuid(yield* random.uuidV7()));
    });

    // Stored and signalled as one step: a decision whose request ends in between still wakes whoever waits on it.
    const decide = (approvalId: ApprovalId, decision: Decision, actor: Actor) =>
      Effect.gen(function* () {
        const activityId = ActivityId.fromUuid(yield* random.uuidV7());

        return yield* store.decide(approvalId, decision, { activityId, actor }).pipe(
          Effect.tap((approval) => PubSub.publish(decided, approval)),
          Effect.uninterruptible,
        );
      }).pipe(Effect.withSpan("Approvals.decide"));

    const watch = (approvalId: ApprovalId) =>
      Stream.unwrap(
        Effect.gen(function* () {
          // Subscribed before the first read, so a decision between the two still signals.
          const subscription = yield* PubSub.subscribe(decided);

          const signals = Stream.fromSubscription(subscription).pipe(
            Stream.filter(({ id }) => id === approvalId),
          );

          return Stream.concat(Stream.fromEffect(store.get(approvalId)), signals).pipe(
            Stream.takeUntil((approval) => approval.status !== "pending"),
          );
        }),
      );

    const decisions = Effect.map(PubSub.subscribe(decided), Stream.fromSubscription);

    return Service.of({
      request,
      decide,
      get: store.get,
      pending: store.pending,
      watch,
      requestedBy: store.requestedBy,
      decisions,
    });
  }),
);

export * as Approvals from "./approvals.ts";
