import type {
  ConnectionEdit,
  ConnectionId,
  ConnectionIdTaken,
  ConnectionNotFound,
  WebReach,
} from "@goodbots/domain/connection";
import type { Settings } from "@goodbots/domain/settings";
import type { SaveRefused } from "@goodbots/domain/version";
import type { DateTime, Effect } from "effect";
import { Context } from "effect";

/** The install's settings, read from the workspace on every call. A turn reads them once, with its agent. */
export interface Interface {
  /** Never fails: a setting goodbots can't read takes its default, and `warnings` says so. */
  readonly current: Effect.Effect<Settings>;
  /** Writes a line that connects `id` to `reach`. All else in the file stays as it is, or it is refused, as below. */
  readonly addConnection: (
    id: ConnectionId,
    reach: WebReach,
  ) => Effect.Effect<void, ConnectionIdTaken | SaveRefused>;
  readonly changeConnection: (
    id: ConnectionId,
    change: ConnectionEdit,
  ) => Effect.Effect<void, ConnectionNotFound | SaveRefused>;
  /** Writes `model` as the one agents think with when their file names none. Refused where the file has a list of them. */
  readonly chooseModel: (model: string) => Effect.Effect<void, SaveRefused>;
  /** Writes `timezone` as yours. */
  readonly setTimezone: (timezone: DateTime.TimeZone.Named) => Effect.Effect<void, SaveRefused>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Settings") {}

export * as Settings from "./settings.ts";
