import type { ActivityId, Attribution } from "@goodbots/domain/activity";
import type {
  Approval,
  ApprovalConflict,
  ApprovalId,
  ApprovalNotFound,
  CallIdTaken,
  Decision,
  Requester,
} from "@goodbots/domain/approval";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type { Effect } from "effect";
import { Context } from "effect";

/** Where approvals are kept, each with the activity that asked for it and the one that decided it. */
export interface Interface {
  /**
   * Stores a pending approval and its requester's activity in one write, unless its requester asked for the same
   * call id already: then the same call answers the approval as stored, and another call fails. A call without an
   * id is a new approval each time. It takes an activity id, not an `Attribution`: who acted is the approval's
   * requester.
   */
  readonly request: (
    approval: Approval,
    activityId: ActivityId,
  ) => Effect.Effect<Approval, ProjectNotFound | CallIdTaken>;
  /** Decides a pending approval once. Deciding it again the same way answers it as it is, with no new activity. */
  readonly decide: (
    approvalId: ApprovalId,
    decision: Decision,
    by: Attribution,
  ) => Effect.Effect<Approval, ApprovalNotFound | ApprovalConflict>;
  readonly get: (approvalId: ApprovalId) => Effect.Effect<Approval, ApprovalNotFound>;
  /** Oldest first. */
  readonly pending: Effect.Effect<ReadonlyArray<Approval>>;
  /** Every approval `requester` asked for, in any status, oldest first. */
  readonly requestedBy: (requester: Requester) => Effect.Effect<ReadonlyArray<Approval>>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/core/ApprovalStore",
) {}

export * as ApprovalStore from "./approval-store.ts";
