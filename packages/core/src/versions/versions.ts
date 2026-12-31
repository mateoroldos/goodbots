import type { Activity, Attribution, WorkspaceSave } from "@goodbots/domain/activity";
import type { AgentId, AgentPart } from "@goodbots/domain/agent";
import type { CommitId } from "@goodbots/domain/thread";
import type { VersionDiff, VersionPage } from "@goodbots/domain/version";
import type { SaveRefused } from "@goodbots/domain/version";
import { VersionNotFound } from "@goodbots/domain/version";
import { Context, Effect, Option } from "effect";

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
  /**
   * The parts of the agent one of those versions changed. None when it made or deleted the file, changed only how it is
   * written, or can't be read on both sides.
   */
  readonly changed: (
    agentId: AgentId,
    versionId: CommitId,
  ) => Effect.Effect<ReadonlyArray<AgentPart>>;
  /**
   * Writes the agent's file as one of its versions left it, as a new version by `by`'s actor that names the one it
   * restores and `by`'s activity. Edits made outside goodbots are saved as a version first, so restoring loses none.
   * Answers the version it made: a file that already reads that way gets none.
   */
  readonly restore: (
    agentId: AgentId,
    versionId: CommitId,
    by: Attribution,
  ) => Effect.Effect<Option.Option<CommitId>, VersionNotFound | SaveRefused>;
  /**
   * Runs `write`, which writes the file `change` is about, and saves the file as a new version by `by`'s actor that names
   * `by`'s activity. Edits made outside goodbots are saved as a version first. When the file can't become a version, it is
   * put back as it was. Answers the version: with History off there is none, and the file is written all the same.
   */
  readonly save: <E>(
    change: WorkspaceSave,
    by: Attribution,
    write: Effect.Effect<void, E>,
  ) => Effect.Effect<Option.Option<CommitId>, E | SaveRefused>;
  /**
   * The activity of the latest changes goodbots made to the workspace, as their versions name it, newest first: what
   * the activity log should hold, so a change whose entry was never written gets it.
   */
  readonly recorded: Effect.Effect<ReadonlyArray<Activity>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Versions") {}

/** What a workspace without History does: it writes, and answers no version, of anything. */
export const none: Interface = {
  current: Effect.succeedNone,
  of: () => Effect.succeed({ versions: [], hasMore: false }),
  diff: (_, versionId) => Effect.fail(new VersionNotFound({ versionId })),
  changed: () => Effect.succeed([]),
  restore: (_, versionId) => Effect.fail(new VersionNotFound({ versionId })),
  save: (_, __, write) => Effect.as(write, Option.none()),
  recorded: Effect.succeed([]),
};

export * as Versions from "./versions.ts";
