import { ScheduleStore } from "@goodbots/core/schedule-store";
import type { Attribution } from "@goodbots/domain/activity";
import { scheduleChanged } from "@goodbots/domain/activity";
import { Origins } from "@goodbots/domain/origin";
import type { RunId, ScheduleChange, ScheduleId } from "@goodbots/domain/schedule";
import { Became, Rhythm, Run, Schedule, ScheduleNotFound } from "@goodbots/domain/schedule";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import { Array, DateTime, Effect, Layer, Option, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { requireProject, withoutNulls } from "./rows.ts";
import { schedule as table, scheduleRun } from "./schema.ts";

/** A schedule row: the domain schedule with its rhythm, its origins and what Undo gives back as JSON text. */
const ScheduleRow = Schema.Struct({
  ...Schedule.fields,
  origins: Schema.optionalKey(Schema.fromJsonString(Origins)),
  when: Schema.fromJsonString(Rhythm),
  undo: Schema.optionalKey(Schema.fromJsonString(Schedule.fields.undo.schema)),
});

const toRow = Schema.encodeEffect(ScheduleRow);

const fromRow = Schema.decodeUnknownEffect(ScheduleRow);

const RunRow = Schema.Struct({ ...Run.fields, became: Schema.fromJsonString(Became) });

const runToRow = Schema.encodeEffect(RunRow);

const runFromRow = Schema.decodeUnknownEffect(RunRow);

const becameToText = Schema.encodeEffect(Schema.fromJsonString(Became));

export const layer = Layer.effect(
  ScheduleStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    const add = Effect.fn("ScheduleStore.add")(function* (value: Schedule, by: Attribution) {
      const row = yield* toRow(value).pipe(Effect.orDie);

      yield* write(
        scheduleChanged(value, "added", value.createdAt, by),
        Effect.gen(function* () {
          if (value.projectId !== undefined) {
            yield* requireProject(database, value.projectId);
          }

          yield* database.insert(table).values(row).pipe(Effect.orDie);
        }),
      );
    });

    const save = Effect.fn("ScheduleStore.save")(function* (
      value: Schedule,
      change: ScheduleChange,
      by: Attribution,
    ) {
      const {
        origins = null,
        undo = null,
        dueAt = null,
        endedAt = null,
        ...row
      } = yield* toRow(value).pipe(Effect.orDie);

      yield* write(
        scheduleChanged(value, change, yield* DateTime.now, by),
        Effect.gen(function* () {
          const found = yield* database
            .update(table)
            .set({ ...row, origins, undo, dueAt, endedAt })
            .where(eq(table.id, value.id))
            .returning({ id: table.id })
            .pipe(Effect.orDie);

          if (found.length === 0) {
            return yield* new ScheduleNotFound({ scheduleId: value.id });
          }
        }),
      );
    });

    const get = Effect.fn("ScheduleStore.get")(function* (scheduleId: ScheduleId) {
      const [row] = yield* database
        .select()
        .from(table)
        .where(eq(table.id, scheduleId))
        .pipe(Effect.orDie);

      if (row === undefined) {
        return yield* new ScheduleNotFound({ scheduleId });
      }

      return yield* fromRow(withoutNulls(row)).pipe(Effect.orDie);
    });

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(table).orderBy(asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("ScheduleStore.list"));

    const due = Effect.fn("ScheduleStore.due")(function* (now: DateTime.Utc) {
      const rows = yield* database
        .select()
        .from(table)
        .where(lte(table.dueAt, DateTime.formatIso(now)))
        .orderBy(asc(table.dueAt), asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }, Effect.orDie);

    const addRuns = Effect.fnUntraced(function* (runs: ReadonlyArray<Run>) {
      const rows = yield* Effect.forEach(runs, (run) =>
        Effect.map(runToRow(run), (row) => ({ ...row, kind: run.became._tag })),
      );

      if (Array.isReadonlyArrayNonEmpty(rows)) {
        yield* database
          .insert(scheduleRun)
          .values([...rows])
          .onConflictDoNothing({ target: [scheduleRun.scheduleId, scheduleRun.dueAt] });
      }
    });

    const settle = Effect.fn("ScheduleStore.settle")(function* (
      { id, dueAt }: Schedule,
      runs: ReadonlyArray<Run>,
      next: Option.Option<DateTime.Utc>,
    ) {
      if (dueAt === undefined) {
        return;
      }

      const now = DateTime.formatIso(yield* DateTime.now);

      const moved = Option.match(next, {
        onNone: () => ({ dueAt: null, endedAt: now }),
        onSome: (date) => ({ dueAt: DateTime.formatIso(date) }),
      });

      yield* database.transaction(() =>
        Effect.gen(function* () {
          const found = yield* database
            .update(table)
            .set(moved)
            .where(and(eq(table.id, id), eq(table.dueAt, DateTime.formatIso(dueAt))))
            .returning({ id: table.id });

          if (Array.isReadonlyArrayNonEmpty(found)) {
            yield* addRuns(runs);
          }
        }),
      );
    }, Effect.orDie);

    const addRun = Effect.fn("ScheduleStore.addRun")((run: Run) => Effect.orDie(addRuns([run])));

    const became = Effect.fn("ScheduleStore.became")(function* (runId: RunId, value: Became) {
      yield* database
        .update(scheduleRun)
        .set({ kind: value._tag, became: yield* becameToText(value) })
        .where(eq(scheduleRun.id, runId));
    }, Effect.orDie);

    const starting = Effect.gen(function* () {
      const rows = yield* database
        .select()
        .from(scheduleRun)
        .where(eq(scheduleRun.kind, "Due" satisfies Became["_tag"]))
        .orderBy(asc(scheduleRun.id));

      return yield* Effect.forEach(rows, (row) => runFromRow(row));
    }).pipe(Effect.orDie, Effect.withSpan("ScheduleStore.starting"));

    const runs = Effect.fn("ScheduleStore.runs")(function* (scheduleId: ScheduleId, count: number) {
      const rows = yield* database
        .select()
        .from(scheduleRun)
        .where(eq(scheduleRun.scheduleId, scheduleId))
        .orderBy(desc(scheduleRun.dueAt))
        .limit(count);

      return yield* Effect.forEach(rows, (row) => runFromRow(row));
    }, Effect.orDie);

    return ScheduleStore.Service.of({
      add,
      save,
      get,
      list,
      due,
      settle,
      addRun,
      became,
      starting,
      runs,
    });
  }),
);

export * as SqliteScheduleStore from "./schedule-store.ts";
