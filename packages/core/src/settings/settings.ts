import type { Settings } from "@goodbots/domain/settings";
import type { Effect } from "effect";
import { Context } from "effect";

/** The install's settings, read from the workspace on every call. A turn reads them once, with its agent. */
export interface Interface {
  /** Never fails: a setting goodbots can't read takes its default, and `warnings` says so. */
  readonly current: Effect.Effect<Settings>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Settings") {}

export * as Settings from "./settings.ts";
