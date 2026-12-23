import { ActivityId, agentCreated, agentRestored } from "@goodbots/domain/activity";
import type { Actor } from "@goodbots/domain/activity";
import type { AgentDraft, AgentId, AgentIdTaken } from "@goodbots/domain/agent";
import { AgentIdMissing, agentIdOf } from "@goodbots/domain/agent";
import type { CommitId } from "@goodbots/domain/thread";
import type { SaveRefused, VersionNotFound } from "@goodbots/domain/version";
import { Context, DateTime, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { Agents } from "../agents/agents.ts";
import { Versions } from "./versions.ts";

/** Changes to the workspace, each a version with its activity; with History off, the activity alone. */
export interface Interface {
  /** Writes a new agent's file, named after the agent, recorded as `actor`'s activity. Answers the agent's id. */
  readonly create: (
    draft: AgentDraft,
    actor: Actor,
  ) => Effect.Effect<AgentId, AgentIdMissing | AgentIdTaken | SaveRefused>;
  /**
   * Writes an agent's file as one of its versions left it, recorded as `actor`'s activity with the version it made.
   * Answers whether it made one: a file that already reads that way gets no version and no activity.
   */
  readonly restore: (
    agentId: AgentId,
    versionId: CommitId,
    actor: Actor,
  ) => Effect.Effect<boolean, VersionNotFound | SaveRefused>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/History") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const agents = yield* Agents.Service;
    const versions = yield* Versions.Service;
    const log = yield* ActivityLog.Service;
    const random = yield* SecureRandom;

    // The version can't share the activity's transaction, so it comes first and names the activity; the activity
    // then names the version. Uninterruptible, so a version made always gets its activity.
    const restore = Effect.fn("History.restore")(function* (
      agentId: AgentId,
      versionId: CommitId,
      actor: Actor,
    ) {
      const by = { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
      const made = yield* versions.restore(agentId, versionId, by);

      if (Option.isNone(made)) {
        return false;
      }

      yield* log.record(
        agentRestored(
          { agentId, restored: versionId, version: made.value },
          yield* DateTime.now,
          by,
        ),
      );

      return true;
    }, Effect.uninterruptible);

    const create = Effect.fn("History.create")(function* (draft: AgentDraft, actor: Actor) {
      const agentId = yield* Effect.mapError(
        Effect.fromOption(agentIdOf(draft.name)),
        () => new AgentIdMissing({ name: draft.name }),
      );

      const by = { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
      const version = yield* versions.save(agentId, by, agents.create(agentId, draft));

      yield* log.record(agentCreated(agentId, version, yield* DateTime.now, by));

      return agentId;
    }, Effect.uninterruptible);

    // A version made just before goodbots stopped, or while the database failed, has no entry: it gets it now.
    yield* Effect.forEach(yield* versions.recorded, log.record);

    return Service.of({ create, restore });
  }),
);

export * as History from "./history.ts";
