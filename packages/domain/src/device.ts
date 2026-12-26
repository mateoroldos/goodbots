import { DateTime, Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Text } from "./text.ts";

export const DeviceId = PrefixedId("dev", "DeviceId");

export type DeviceId = typeof DeviceId.Type;

/** What a device is called in the app, such as "Safari on iPhone". */
export const DeviceName = Text.check(Schema.isMaxLength(100));

/** A browser you signed in to goodbots. Whoever holds one reads everything and approves as you. */
export const Device = Schema.Struct({
  id: DeviceId,
  name: DeviceName,
  createdAt: Schema.DateTimeUtcFromString,
  /** When it last asked for something, to the hour. */
  usedAt: Schema.DateTimeUtcFromString,
});

export type Device = typeof Device.Type;

/**
 * When a device has to sign in again: 30 days after its last use, and 90 after it signed in. Only the second stops
 * someone who stole a session, as they keep it in use.
 */
export const endOf = ({ createdAt, usedAt }: Device) =>
  DateTime.min(DateTime.add(usedAt, { days: 30 }), DateTime.add(createdAt, { days: 90 }));

/** Whether a device is signed in at `now`. One used well after `now` isn't: the clock went back, so its end can't be told. */
export const isSignedIn = (device: Device, now: DateTime.Utc) =>
  DateTime.isLessThan(now, endOf(device)) &&
  DateTime.isLessThan(device.usedAt, DateTime.add(now, { hours: 1 }));

/** The link was used, is older than ten minutes, was cancelled by a sign-out, or never was one. */
export class DeviceLinkEnded extends Schema.TaggedError<
  DeviceLinkEnded,
  { readonly brand: unique symbol }
>()("DeviceLinkEnded", {}, { httpApiStatus: 401 }) {}
