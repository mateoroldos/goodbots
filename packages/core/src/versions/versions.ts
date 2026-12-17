import type { CommitId } from "@goodbots/domain/thread";
import type { Effect, Option } from "effect";
import { Context } from "effect";

/** The workspace's versions. */
export interface Interface {
  /**
   * Saves the edits made outside goodbots as a version, if there are any, then answers the version the workspace is
   * at. None when there is no version to name: History is off, or git couldn't save the edits, which the log explains.
   */
  readonly current: Effect.Effect<Option.Option<CommitId>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Versions") {}

export * as Versions from "./versions.ts";
