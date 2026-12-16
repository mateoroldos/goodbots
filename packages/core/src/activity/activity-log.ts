import type { Activity } from "@goodbots/domain/activity";
import type { Effect } from "effect";
import { Context } from "effect";

/** What changed in the install. Stores write entries together with the change they record. */
export interface Interface {
  /** The newest `count` entries, newest first. */
  readonly latest: (count: number) => Effect.Effect<ReadonlyArray<Activity>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ActivityLog") {}

export * as ActivityLog from "./activity-log.ts";
