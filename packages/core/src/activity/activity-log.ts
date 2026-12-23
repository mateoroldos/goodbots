import type { Action, Activity, Actor } from "@goodbots/domain/activity";
import type { TurnId } from "@goodbots/domain/turn";
import type { DateTime, Effect, Stream } from "effect";
import { Context } from "effect";

/** How many changes `actor` started without asking you. */
export interface UnaskedCount {
  readonly actor: Actor;
  readonly count: number;
}

/** What changed in the install. A store writes an entry together with the change it records; a change the database doesn't hold is recorded after it. */
export interface Interface {
  /** The newest `count` entries, newest first, or of `kind` alone. */
  readonly latest: (count: number, kind?: Action["_tag"]) => Effect.Effect<ReadonlyArray<Activity>>;
  /** How many entries were written at `time` or after. */
  readonly countSince: (time: DateTime.Utc) => Effect.Effect<number>;
  /** How many changes each agent started without asking you, at `time` or after, for those that started some. */
  readonly unaskedSince: (time: DateTime.Utc) => Effect.Effect<ReadonlyArray<UnaskedCount>>;
  /**
   * How many entries were written since goodbots started, now and after each: every change with activity moves it,
   * so a reader of anything activity records reads it again when it moves.
   */
  readonly follow: Stream.Stream<number>;
  /**
   * Writes the entry of a change the database doesn't hold, once the change is made: a workspace change makes its
   * version first, then records it here with the version's id. A call that changes something outside is recorded
   * before it runs instead, as nothing here can take it back. An entry already written stays as it is.
   */
  readonly record: (entry: Activity) => Effect.Effect<void>;
  /** The changes a turn started without asking you, `ChangeStartedUnasked` entries, oldest first. */
  readonly unaskedIn: (turnId: TurnId) => Effect.Effect<ReadonlyArray<Activity>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ActivityLog") {}

export * as ActivityLog from "./activity-log.ts";
