import { command, getRequestEvent, query } from "$app/server";
import { Devices } from "@goodbots/core/devices";
import { DeviceId } from "@goodbots/domain/device";
import { Array, DateTime, Effect, Order, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Session } from "#lib/server/session.ts";

/** A browser that is signed in, as the page shows it. */
export interface DeviceView {
  readonly id: DeviceId;
  readonly name: string;
  /** It is the browser that asks. */
  readonly isThis: boolean;
  readonly signedInAt: string;
  readonly usedAt: string;
}

/** Every device signed in: the one that asks first, then the last used. */
export const listDevices = query(() => {
  const { device: own } = getRequestEvent().locals;

  return CoreRuntime.run(
    Devices.Service.use((devices) => devices.list).pipe(
      Effect.map((devices) =>
        Array.sortWith(
          Array.map(devices, ({ id, name, createdAt, usedAt }): DeviceView => ({
            id,
            name,
            isThis: id === own?.id,
            signedInAt: DateTime.formatIso(createdAt),
            usedAt: DateTime.formatIso(usedAt),
          })),
          (device: DeviceView) => !device.isThis,
          Order.Boolean,
        ),
      ),
    ),
  );
});

/** Signs one device out: what it has open closes at once, and it needs a new link to come back. */
export const signOutDevice = command(Schema.toStandardSchemaV1(DeviceId), async (deviceId) => {
  const { cookies, locals } = getRequestEvent();

  await CoreRuntime.run(Devices.Service.use((devices) => devices.signOut(deviceId)));

  if (deviceId === locals.device?.id) {
    Session.end(cookies);
  } else {
    await listDevices().refresh();
  }
});

/** Signs every device out but the one that asks. */
export const signOutOthers = command(async () => {
  const { device } = getRequestEvent().locals;

  if (device !== undefined) {
    await CoreRuntime.run(Devices.Service.use((devices) => devices.signOutOthers(device.id)));
  }

  await listDevices().refresh();
});
