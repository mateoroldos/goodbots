import { DeviceStore } from "@goodbots/core/device-store";
import type { Attribution } from "@goodbots/domain/activity";
import { deviceSignedIn, deviceSignedOut } from "@goodbots/domain/activity";
import type { DeviceId } from "@goodbots/domain/device";
import { Device } from "@goodbots/domain/device";
import { desc, eq } from "drizzle-orm";
import { Array, Data, DateTime, Effect, Layer, Option, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { device as table } from "./schema.ts";

/** The device was signed out since it was read. */
class Raced extends Data.TaggedError("Raced") {}

const toRow = Schema.encodeEffect(Device);

const fromRow = Schema.decodeUnknownEffect(Device);

export const layer = Layer.effect(
  DeviceStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    const add = Effect.fn("DeviceStore.add")(
      (device: Device, key: Parameters<DeviceStore.Interface["add"]>[1], by: Attribution) =>
        write(
          deviceSignedIn(device, by),
          Effect.gen(function* () {
            yield* database.insert(table).values({ ...(yield* toRow(device)), ...key });
          }).pipe(Effect.orDie),
        ),
    );

    const list = database
      .select()
      .from(table)
      .orderBy(desc(table.usedAt), desc(table.id))
      .pipe(
        Effect.flatMap((rows) => Effect.forEach(rows, (row) => fromRow(row))),
        Effect.orDie,
        Effect.withSpan("DeviceStore.list"),
      );

    const byTokenHash = Effect.fn("DeviceStore.byTokenHash")(function* (tokenHash: string) {
      const rows = yield* database.select().from(table).where(eq(table.tokenHash, tokenHash));

      return yield* Effect.transposeOption(Option.map(Array.head(rows), (row) => fromRow(row)));
    }, Effect.orDie);

    const byId = Effect.fn("DeviceStore.byId")(function* (deviceId: DeviceId) {
      const rows = yield* database.select().from(table).where(eq(table.id, deviceId));

      return yield* Effect.transposeOption(Option.map(Array.head(rows), (row) => fromRow(row)));
    }, Effect.orDie);

    const use = Effect.fn("DeviceStore.use")(function* (deviceId: DeviceId, at: DateTime.Utc) {
      const used = yield* database
        .update(table)
        .set({ usedAt: DateTime.formatIso(at) })
        .where(eq(table.id, deviceId))
        .returning({ id: table.id });

      return used.length > 0;
    }, Effect.orDie);

    const remove = Effect.fn("DeviceStore.remove")(function* (deviceId: DeviceId, by: Attribution) {
      const at = yield* DateTime.now;

      const device = yield* byId(deviceId);

      if (Option.isNone(device)) {
        return;
      }

      yield* write(
        deviceSignedOut(device.value, at, by),
        Effect.gen(function* () {
          const removed = yield* database
            .delete(table)
            .where(eq(table.id, deviceId))
            .returning({ id: table.id })
            .pipe(Effect.orDie);

          // Signed out already, since it was read: one sign-out is recorded.
          if (removed.length === 0) {
            return yield* new Raced();
          }
        }),
      ).pipe(Effect.catchTag("Raced", () => Effect.void));
    });

    return DeviceStore.Service.of({ add, list, byTokenHash, byId, use, remove });
  }),
);

export * as SqliteDeviceStore from "./device-store.ts";
