import type { ActivityId, Attribution } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type {
  Approval,
  ApprovalConflict,
  ApprovalId,
  ApprovalNotFound,
  CallIdTaken,
  Decision,
  Requester,
} from "@goodbots/domain/approval";
import type { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import type { Turn } from "@goodbots/domain/turn";
import type { DateTime, Effect } from "effect";
import { Context } from "effect";

/** A call an agent asked you about, without what it takes to show it. */
export interface Summary extends Pick<Approval, "id" | "ruledBy" | "status" | "decidedAt"> {
  /** The turn that asked, with its agent. None when an agent goodbots doesn't run asked. */
  readonly turn?: Pick<Turn, "id" | "status" | "updatedAt"> & { readonly agentId: AgentId };
  /** Whether a later turn of its thread ended by itself. */
  readonly wentOn: boolean;
  /** The name of the tool it calls. */
  readonly tool: string;
}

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
  /**
   * The calls agents asked you about in a project that you decided from `since` on, the latest first, then those you
   * haven't decided yet, oldest first. At most 500, so a status nobody writes for months stays quick to check.
   */
  readonly pendingOrDecidedSince: (
    projectId: ProjectId,
    since: DateTime.Utc,
  ) => Effect.Effect<ReadonlyArray<Summary>>;
  /** Every approval `requester` asked for, in any status, oldest first. */
  readonly requestedBy: (requester: Requester) => Effect.Effect<ReadonlyArray<Approval>>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/core/ApprovalStore",
) {}

export * as ApprovalStore from "./approval-store.ts";
