import { ActivityLog } from "@goodbots/core/activity-log";
import type { Activity as ActivityType } from "@goodbots/domain/activity";
import { Action, Activity, Actor } from "@goodbots/domain/activity";
import { desc } from "drizzle-orm";
import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun";
import { Effect, Layer, Schema } from "effect";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { activity as table } from "./schema.ts";

/** An activity row: the domain entry with its actor and action as JSON text. */
const Row = Schema.Struct({
  ...Activity.fields,
  actor: Schema.fromJsonString(Actor),
  action: Schema.fromJsonString(Action),
});

const toRow = Schema.encodeEffect(Row);

const fromRow = Schema.decodeUnknownEffect(Row);

/**
 * The only way a store writes a change that has activity: `body` and the entry commit together or not at all.
 * Storage failures are defects; `body`'s own failures roll the transaction back and pass through.
 */
export const write = <A, E>(
  database: EffectSQLiteBunDatabase,
  entry: ActivityType,
  body: Effect.Effect<A, E>,
) =>
  database
    .transaction(() =>
      Effect.gen(function* () {
        const result = yield* body;
        const row = yield* toRow(entry).pipe(Effect.orDie);

        yield* database
          .insert(table)
          .values({ ...row, kind: entry.action._tag })
          .pipe(Effect.orDie);

        return result;
      }),
    )
    .pipe(Effect.catchTag("SqlError", Effect.die));

export const layer = Layer.effect(
  ActivityLog.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;

    const latest = Effect.fn("ActivityLog.latest")(function* (count: number) {
      const rows = yield* database.select().from(table).orderBy(desc(table.id)).limit(count);

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }, Effect.orDie);

    return ActivityLog.Service.of({ latest });
  }),
);

export * as SqliteActivityLog from "./activity-log.ts";
