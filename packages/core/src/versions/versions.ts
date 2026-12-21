import type { AgentId } from "@goodbots/domain/agent";
import type { CommitId } from "@goodbots/domain/thread";
import type { VersionDiff, VersionPage } from "@goodbots/domain/version";
import { VersionNotFound } from "@goodbots/domain/version";
import type { Option } from "effect";
import { Context, Effect } from "effect";

/** The workspace's versions. */
export interface Interface {
  /**
   * Saves the edits made outside goodbots as a version, if there are any, then answers the version the workspace is
   * at. None when there is no version to name: History is off, or git couldn't save the edits, which the log explains.
   */
  readonly current: Effect.Effect<Option.Option<CommitId>>;
  /** The versions that changed an agent's file, newest first: the first page, or the one after the version `after`. */
  readonly of: (agentId: AgentId, after?: CommitId) => Effect.Effect<VersionPage>;
  /** What one of those versions changed in the agent's file. */
  readonly diff: (
    agentId: AgentId,
    versionId: CommitId,
  ) => Effect.Effect<VersionDiff, VersionNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Versions") {}

/** What a workspace without History answers: no version, of anything. */
export const none: Interface = {
  current: Effect.succeedNone,
  of: () => Effect.succeed({ versions: [], hasMore: false }),
  diff: (_, versionId) => Effect.fail(new VersionNotFound({ versionId })),
};

export * as Versions from "./versions.ts";
