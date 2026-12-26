import type { Attribution } from "@goodbots/domain/activity";
import type { Device, DeviceId } from "@goodbots/domain/device";
import type { PasskeyId } from "@goodbots/domain/passkey";
import type { DateTime, Effect, Option } from "effect";
import { Context } from "effect";

/** Where the devices you signed in are kept, each with the hash of its token and never the token. */
export interface Interface {
  /** Adds a device, with its activity. A duplicate id or hash is a defect, and so is a passkey that isn't there. */
  readonly add: (
    device: Device,
    key: { readonly tokenHash: string; readonly passkeyId: PasskeyId | undefined },
    by: Attribution,
  ) => Effect.Effect<void>;
  /** Every device, whether or not it still is signed in, the last used first. */
  readonly list: Effect.Effect<ReadonlyArray<Device>>;
  /** The device whose token has this hash, whether or not it still is signed in. */
  readonly byTokenHash: (tokenHash: string) => Effect.Effect<Option.Option<Device>>;
  /** The device with this id, whether or not it still is signed in. */
  readonly byId: (deviceId: DeviceId) => Effect.Effect<Option.Option<Device>>;
  /** Marks a device used at `at`. Answers whether it is there: one signed out meanwhile never comes back. */
  readonly use: (deviceId: DeviceId, at: DateTime.Utc) => Effect.Effect<boolean>;
  /** Deletes a device, with its activity. One that isn't there records nothing. */
  readonly remove: (deviceId: DeviceId, by: Attribution) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/DeviceStore") {}

export * as DeviceStore from "./device-store.ts";
