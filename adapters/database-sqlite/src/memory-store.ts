import { MemoryStore } from "@goodbots/core/memory-store";
import type { Attribution } from "@goodbots/domain/activity";
import { Actor, memoryEdited, memoryForgotten, memoryRemembered } from "@goodbots/domain/activity";
import type { MemoryId } from "@goodbots/domain/memory";
import { Memory, MemoryNotFound, MemorySource } from "@goodbots/domain/memory";
import { MemoryVersion } from "@goodbots/domain/memory-version";
import type { ProjectId } from "@goodbots/domain/project";
import { ToolCall } from "@goodbots/domain/approval";
import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { DateTime, Effect, Layer, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { requireProject, withoutNulls } from "./rows.ts";
import { approval, memory, memoryVersion } from "./schema.ts";

const toRow = Schema.encodeEffect(Memory);

const fromRow = Schema.decodeUnknownEffect(Memory);

/** A version row: the domain version with its author and source as JSON text. */
const VersionRow = Schema.Struct({
  ...MemoryVersion.fields,
  author: Schema.fromJsonString(Actor),
  source: Schema.optionalKey(Schema.fromJsonString(MemorySource)),
});

const versionToRow = Schema.encodeEffect(VersionRow);

const versionFromRow = Schema.decodeUnknownEffect(VersionRow);

const callToText = Schema.encodeEffect(Schema.fromJsonString(ToolCall));

const callFromText = Schema.decodeUnknownEffect(Schema.fromJsonString(ToolCall));

/** A call's params, when they are named values, as a tool's are. */
const namedParams = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** What stands in an approval's call for the text of a memory since forgotten. */
const forgottenText = "(forgotten)";

export const layer = Layer.effect(
  MemoryStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    /** Stores the state `value` is in as its newest version, made by `by` at `at`. */
    const addVersion = Effect.fnUntraced(function* (
      value: Memory,
      source: MemorySource | undefined,
      by: Attribution,
      at: DateTime.Utc,
    ) {
      const made = {
        id: by.activityId,
        memoryId: value.id,
        ...Struct.pick(value, ["projectId", "text"]),
        author: by.actor,
        createdAt: at,
      };

      const version = MemoryVersion.make(source === undefined ? made : { ...made, source });

      yield* database.insert(memoryVersion).values(yield* versionToRow(version));
    }, Effect.orDie);

    const get = Effect.fnUntraced(function* (memoryId: MemoryId) {
      const [row] = yield* database
        .select()
        .from(memory)
        .where(eq(memory.id, memoryId))
        .pipe(Effect.orDie);

      if (row === undefined) {
        return yield* new MemoryNotFound({ memoryId });
      }

      return yield* fromRow(withoutNulls(row)).pipe(Effect.orDie);
    });

    /**
     * Blanks, in every approval that asked for a Remember call with a text `memoryId` held, that text and the reason
     * the agent gave, which may repeat it. An approval that was denied, or whose text another memory held already,
     * is blanked too.
     */
    const blankAsked = Effect.fnUntraced(function* (memoryId: MemoryId) {
      const held = yield* database
        .selectDistinct({ text: memoryVersion.text })
        .from(memoryVersion)
        .where(eq(memoryVersion.memoryId, memoryId));

      yield* Effect.forEach(held, ({ text }) =>
        Effect.gen(function* () {
          const asked = yield* database
            .select({ id: approval.id, call: approval.call })
            .from(approval)
            .where(
              and(
                eq(sql`json_extract(${approval.call}, '$.name')`, "Remember"),
                eq(sql`json_extract(${approval.call}, '$.params.text')`, text),
              ),
            );

          yield* Effect.forEach(asked, ({ id, call }) =>
            Effect.gen(function* () {
              const stored = yield* callFromText(call);
              const params = yield* Effect.fromOption(namedParams(stored.params));

              const blanked = yield* callToText({
                ...stored,
                params: { ...params, text: forgottenText },
              });

              yield* database
                .update(approval)
                .set({ call: blanked, reason: null })
                .where(eq(approval.id, id));
            }),
          );
        }),
      );
    }, Effect.orDie);

    const remember = Effect.fn("MemoryStore.remember")(function* (
      value: Memory,
      source: MemorySource | undefined,
      by: Attribution,
    ) {
      const row = yield* toRow(value).pipe(Effect.orDie);

      yield* write(
        memoryRemembered(value, value.createdAt, by),
        Effect.gen(function* () {
          if (value.projectId !== undefined) {
            yield* requireProject(database, value.projectId);
          }

          yield* database.insert(memory).values(row).pipe(Effect.orDie);

          yield* addVersion(value, source, by, value.createdAt);
        }),
      );
    });

    const edit = Effect.fn("MemoryStore.edit")(function* (
      memoryId: MemoryId,
      text: Memory["text"],
      source: MemorySource | undefined,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;
      const changed = Memory.make({ ...(yield* get(memoryId)), text, updatedAt: at });
      const row = yield* toRow(changed).pipe(Effect.orDie);

      yield* write(
        memoryEdited(changed, at, by),
        Effect.gen(function* () {
          const found = yield* database
            .update(memory)
            .set({ text: row.text, updatedAt: row.updatedAt })
            .where(eq(memory.id, memoryId))
            .returning({ id: memory.id })
            .pipe(Effect.orDie);

          // Forgotten since it was read: nothing is written.
          if (found.length === 0) {
            return yield* new MemoryNotFound({ memoryId });
          }

          yield* addVersion(changed, source, by, at);
        }),
      );

      return changed;
    });

    const forget = Effect.fn("MemoryStore.forget")(function* (memoryId: MemoryId, by: Attribution) {
      const at = yield* DateTime.now;
      const forgotten = yield* get(memoryId);

      const deleted = write(
        memoryForgotten(forgotten, at, by),
        Effect.gen(function* () {
          yield* blankAsked(memoryId);

          yield* database
            .delete(memoryVersion)
            .where(eq(memoryVersion.memoryId, memoryId))
            .pipe(Effect.orDie);

          const found = yield* database
            .delete(memory)
            .where(eq(memory.id, memoryId))
            .returning({ id: memory.id })
            .pipe(Effect.orDie);

          // Forgotten already, since it was read: one forget is recorded.
          if (found.length === 0) {
            return yield* new MemoryNotFound({ memoryId });
          }
        }),
      );

      // The log of latest writes beside the database still holds the rows: this empties it into the database, where
      // deleted rows are overwritten. It waits for a program that is reading the database, up to the time the
      // connection waits for any lock, and then leaves the log for the next forget.
      const emptied = database.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`).pipe(Effect.orDie);

      // Together, so a request that ends after the delete can't leave the words in the log.
      yield* Effect.uninterruptible(Effect.andThen(deleted, emptied));

      return forgotten;
    });

    const readableIn = Effect.fn("MemoryStore.readableIn")(function* (
      projectId: ProjectId | undefined,
    ) {
      const rows = yield* database
        .select()
        .from(memory)
        .where(
          projectId === undefined
            ? isNull(memory.projectId)
            : or(isNull(memory.projectId), eq(memory.projectId, projectId)),
        )
        .orderBy(asc(memory.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }, Effect.orDie);

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(memory).orderBy(asc(memory.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("MemoryStore.list"));

    const versions = Effect.fn("MemoryStore.versions")(function* (memoryId: MemoryId) {
      yield* get(memoryId);

      const rows = yield* database
        .select()
        .from(memoryVersion)
        .where(eq(memoryVersion.memoryId, memoryId))
        .orderBy(desc(memoryVersion.id))
        .pipe(Effect.orDie);

      return yield* Effect.forEach(rows, (row) => versionFromRow(withoutNulls(row))).pipe(
        Effect.orDie,
      );
    });

    return MemoryStore.Service.of({ remember, edit, forget, readableIn, list, versions });
  }),
);

export * as SqliteMemoryStore from "./memory-store.ts";
