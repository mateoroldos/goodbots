import { ActivityLog } from "@goodbots/core/activity-log";
import type { Action as ActionType, Activity as ActivityType } from "@goodbots/domain/activity";
import { Action, Activity, Actor } from "@goodbots/domain/activity";
import type { TurnId } from "@goodbots/domain/turn";
import { and, asc, count, desc, eq, gte, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Predicate, Schema, SubscriptionRef } from "effect";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { activity as table } from "./schema.ts";

/** An activity row: the domain entry with its actor and action as JSON text. */
const Row = Schema.Struct({
  ...Activity.fields,
  actor: Schema.fromJsonString(Actor),
  action: Schema.fromJsonString(Action),
});

const actorOf = Schema.decodeUnknownEffect(Schema.fromJsonString(Actor));

const toRow = Schema.encodeEffect(Row);

const fromRow = Schema.decodeUnknownEffect(Row);

/** Writes changes that have activity, and counts them. Each store writes through it; the log follows the count. */
export class Writer extends Context.Service<
  Writer,
  {
    /**
     * The only way a store writes a change that has activity: `body` and the entry, which may depend on what `body`
     * answers, commit together or not at all, then the count moves. Storage failures are defects; `body`'s own failures
     * roll the transaction back and pass through.
     */
    readonly write: <A, E>(
      entry: ActivityType | ((result: NoInfer<A>) => ActivityType),
      body: Effect.Effect<A, E>,
    ) => Effect.Effect<A, E>;
    /** How many changes were written since the layer started. */
    readonly written: SubscriptionRef.SubscriptionRef<number>;
  }
>()("@goodbots/database-sqlite/ActivityWriter") {
  static readonly layer = Layer.effect(
    Writer,
    Effect.gen(function* () {
      const database = yield* Drizzle.Service;
      const written = yield* SubscriptionRef.make(0);

      const write = <A, E>(
        entry: ActivityType | ((result: A) => ActivityType),
        body: Effect.Effect<A, E>,
      ) =>
        database
          .transaction(() =>
            Effect.gen(function* () {
              const result = yield* body;
              const activity = Predicate.isFunction(entry) ? entry(result) : entry;
              const row = yield* toRow(activity).pipe(Effect.orDie);

              yield* database
                .insert(table)
                .values({ ...row, kind: activity.action._tag })
                .pipe(Effect.orDie);

              return result;
            }),
          )
          .pipe(
            Effect.catchTag("SqlError", Effect.die),
            Effect.tap(() => SubscriptionRef.update(written, (count) => count + 1)),
            // A request that ends just after the commit can't stop the count from moving.
            Effect.uninterruptible,
          );

      return Writer.of({ write, written });
    }),
  );
}

export const layer = Layer.effect(
  ActivityLog.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { written } = yield* Writer;

    const latest = Effect.fn("ActivityLog.latest")(function* (
      count: number,
      kind?: ActionType["_tag"],
    ) {
      const rows = yield* database
        .select()
        .from(table)
        .where(kind === undefined ? undefined : eq(table.kind, kind))
        .orderBy(desc(table.id))
        .limit(count);

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }, Effect.orDie);

    const countSince = Effect.fn("ActivityLog.countSince")(
      (time: DateTime.Utc) =>
        database.$count(table, gte(table.createdAt, DateTime.formatIso(time))),
      Effect.orDie,
    );

    // Counted only when written, so recording an entry again wakes no reader.
    const record = Effect.fn("ActivityLog.record")(
      function* (entry: ActivityType) {
        const row = yield* toRow(entry);

        const added = yield* database
          .insert(table)
          .values({ ...row, kind: entry.action._tag })
          .onConflictDoNothing()
          .returning({ id: table.id });

        if (added.length > 0) {
          yield* SubscriptionRef.update(written, (count) => count + 1);
        }
      },
      Effect.orDie,
      Effect.uninterruptible,
    );

    const unaskedSince = Effect.fn("ActivityLog.unaskedSince")(function* (time: DateTime.Utc) {
      const rows = yield* database
        .select({ actor: table.actor, count: count() })
        .from(table)
        .where(
          and(
            eq(table.kind, "ChangeStartedUnasked"),
            gte(table.createdAt, DateTime.formatIso(time)),
          ),
        )
        .groupBy(table.actor);

      return yield* Effect.forEach(rows, ({ actor, count }) =>
        Effect.map(actorOf(actor), (actor) => ({ actor, count })),
      );
    }, Effect.orDie);

    const unaskedIn = Effect.fn("ActivityLog.unaskedIn")(function* (turnId: TurnId) {
      const rows = yield* database
        .select()
        .from(table)
        .where(
          and(
            eq(table.kind, "ChangeStartedUnasked"),
            eq(sql`json_extract(${table.action}, '$.turnId')`, turnId),
          ),
        )
        .orderBy(asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }, Effect.orDie);

    return ActivityLog.Service.of({
      latest,
      countSince,
      unaskedSince,
      follow: SubscriptionRef.changes(written),
      record,
      unaskedIn,
    });
  }),
);

export * as SqliteActivityLog from "./activity-log.ts";
