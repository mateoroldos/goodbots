import type { Attribution } from "@goodbots/domain/activity";
import type { Credential, Passkey, PasskeyId } from "@goodbots/domain/passkey";
import type { Effect } from "effect";
import { Context } from "effect";

/** A passkey, and what checks it. */
export interface Kept {
  readonly passkey: Passkey;
  readonly credential: Credential;
}

/** Where your passkeys are kept. */
export interface Interface {
  /** Adds a passkey, with its activity. A duplicate id or credential is a defect. */
  readonly add: (kept: Kept, by: Attribution) => Effect.Effect<void>;
  /** Every passkey, the first added first. */
  readonly list: Effect.Effect<ReadonlyArray<Kept>>;
  /** Writes how often a passkey says it was used. */
  readonly used: (passkeyId: PasskeyId, uses: number) => Effect.Effect<void>;
  /** Deletes a passkey, with its activity and every device it signed in. One that isn't there records nothing. */
  readonly remove: (passkeyId: PasskeyId, by: Attribution) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/PasskeyStore") {}

export * as PasskeyStore from "./passkey-store.ts";
