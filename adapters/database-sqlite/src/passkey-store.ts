import { PasskeyStore } from "@goodbots/core/passkey-store";
import type { Attribution } from "@goodbots/domain/activity";
import { passkeyAdded, passkeyRemoved } from "@goodbots/domain/activity";
import type { PasskeyId } from "@goodbots/domain/passkey";
import { Passkey } from "@goodbots/domain/passkey";
import { asc, eq } from "drizzle-orm";
import { Data, DateTime, Effect, Layer, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { passkey as table } from "./schema.ts";

/** The passkey was removed since it was read. */
class Raced extends Data.TaggedError("Raced") {}

const toRow = Schema.encodeEffect(Passkey);

const fromRow = Schema.decodeUnknownEffect(Passkey);

export const layer = Layer.effect(
  PasskeyStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    const add = Effect.fn("PasskeyStore.add")(
      ({ passkey, credential }: PasskeyStore.Kept, by: Attribution) =>
        write(
          passkeyAdded(passkey, by),
          Effect.gen(function* () {
            const { id: credentialId, publicKey, uses } = credential;

            yield* database
              .insert(table)
              .values({ ...(yield* toRow(passkey)), credentialId, publicKey, uses });
          }).pipe(Effect.orDie),
        ),
    );

    const list = database
      .select()
      .from(table)
      .orderBy(asc(table.id))
      .pipe(
        Effect.flatMap((rows) =>
          Effect.forEach(rows, (row) =>
            Effect.map(fromRow(row), (passkey) => ({
              passkey,
              credential: { id: row.credentialId, publicKey: row.publicKey, uses: row.uses },
            })),
          ),
        ),
        Effect.orDie,
        Effect.withSpan("PasskeyStore.list"),
      );

    const used = Effect.fn("PasskeyStore.used")(function* (passkeyId: PasskeyId, uses: number) {
      yield* database.update(table).set({ uses }).where(eq(table.id, passkeyId));
    }, Effect.orDie);

    const remove = Effect.fn("PasskeyStore.remove")(function* (
      passkeyId: PasskeyId,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;

      const [row] = yield* database
        .select()
        .from(table)
        .where(eq(table.id, passkeyId))
        .pipe(Effect.orDie);

      if (row === undefined) {
        return;
      }

      yield* write(
        passkeyRemoved(yield* Effect.orDie(fromRow(row)), at, by),
        Effect.gen(function* () {
          // Its devices go with it.
          const removed = yield* database
            .delete(table)
            .where(eq(table.id, passkeyId))
            .returning({ id: table.id })
            .pipe(Effect.orDie);

          if (removed.length === 0) {
            return yield* new Raced();
          }
        }),
      ).pipe(Effect.catchTag("Raced", () => Effect.void));
    });

    return PasskeyStore.Service.of({ add, list, used, remove });
  }),
);

export * as SqlitePasskeyStore from "./passkey-store.ts";
