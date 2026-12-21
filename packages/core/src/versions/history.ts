import { ActivityId, agentRestored } from "@goodbots/domain/activity";
import type { Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { CommitId } from "@goodbots/domain/thread";
import type { RestoreRefused, VersionNotFound } from "@goodbots/domain/version";
import { Context, DateTime, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { Versions } from "./versions.ts";

/** Changes to the workspace, each a version with its activity. */
export interface Interface {
  /**
   * Writes an agent's file as one of its versions left it, recorded as `actor`'s activity with the version it made.
   * Answers whether it made one: a file that already reads that way gets no version and no activity.
   */
  readonly restore: (
    agentId: AgentId,
    versionId: CommitId,
    actor: Actor,
  ) => Effect.Effect<boolean, VersionNotFound | RestoreRefused>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/History") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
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

    // A version made just before goodbots stopped, or while the database failed, has no entry: it gets it now.
    yield* Effect.forEach(yield* versions.recorded, log.record);

    return Service.of({ restore });
  }),
);

export * as History from "./history.ts";
