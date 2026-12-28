import { MemoryStore } from "@goodbots/core/memory-store";
import type { Attribution } from "@goodbots/domain/activity";
import {
  Actor,
  memoryChecked,
  memoryDeleted,
  memoryEdited,
  memoryForgotten,
  memoryRemembered,
  memoryUnchecked,
  memoryUnforgotten,
} from "@goodbots/domain/activity";
import type { MemoryId } from "@goodbots/domain/memory";
import { Memory, MemoryNotFound, MemorySource } from "@goodbots/domain/memory";
import { MemoryState, MemoryVersion } from "@goodbots/domain/memory-version";
import { Origins } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import { ToolCall } from "@goodbots/domain/approval";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  max,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Data, DateTime, Effect, Layer, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { requireProject, withoutNulls } from "./rows.ts";
import { approval, memory, memoryVersion } from "./schema.ts";

/** The memory is in the state asked for already, or was deleted since it was read. */
class Raced extends Data.TaggedError("Raced") {}

const originsAsJson = Schema.optionalKey(Schema.fromJsonString(Origins));

/** A memory row: the domain memory with its origins as JSON text. */
const MemoryRow = Schema.Struct({ ...Memory.fields, origins: originsAsJson });

const toRow = Schema.encodeEffect(MemoryRow);

const fromRow = Schema.decodeUnknownEffect(MemoryRow);

/** A version row: the domain version with its origins, author and source as JSON text. */
const VersionRow = Schema.Struct({
  ...MemoryVersion.fields,
  origins: originsAsJson,
  author: Schema.fromJsonString(Actor),
  source: Schema.optionalKey(Schema.fromJsonString(MemorySource)),
});

const versionToRow = Schema.encodeEffect(VersionRow);

const versionFromRow = Schema.decodeUnknownEffect(VersionRow);

/** The state a memory is in: its newest version's row, with the memory's mark. */
const stateFromRow = Schema.decodeUnknownEffect(
  Schema.Struct({ ...VersionRow.fields, checkedAt: MemoryState.fields.checkedAt }),
);

const callToText = Schema.encodeEffect(Schema.fromJsonString(ToolCall));

const callFromText = Schema.decodeUnknownEffect(Schema.fromJsonString(ToolCall));

/** A call's params, when they are named values, as a tool's are. */
const namedParams = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** What stands in an approval's call for the text of a memory since deleted. */
const deletedText = "(deleted)";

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
        ...Struct.pick(value, ["projectId", "text", "origins"]),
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
                params: { ...params, text: deletedText },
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
      origins: Origins | undefined,
      source: MemorySource | undefined,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;
      const { origins: _, checkedAt: __, ...held } = yield* get(memoryId);

      const changed = Memory.make({
        ...held,
        text,
        updatedAt: at,
        ...(origins !== undefined && { origins }),
      });

      const row = yield* toRow(changed).pipe(Effect.orDie);

      yield* write(
        memoryEdited(changed, at, by),
        Effect.gen(function* () {
          const found = yield* database
            .update(memory)
            .set({
              text: row.text,
              origins: row.origins ?? null,
              checkedAt: null,
              updatedAt: row.updatedAt,
            })
            .where(eq(memory.id, memoryId))
            .returning({ id: memory.id })
            .pipe(Effect.orDie);

          // Deleted since it was read: nothing is written.
          if (found.length === 0) {
            return yield* new MemoryNotFound({ memoryId });
          }

          yield* addVersion(changed, source, by, at);
        }),
      );

      return changed;
    });

    /**
     * Sets or clears one of a memory's marks, and records `changed`. The write itself finds one in that state already,
     * so it answers as it is with nothing recorded, also when two requests arrive at once.
     */
    const mark = Effect.fnUntraced(function* (
      memoryId: MemoryId,
      field: "forgottenAt" | "checkedAt",
      isSet: boolean,
      changed: typeof memoryForgotten,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;
      const held = yield* get(memoryId);

      yield* write(
        changed(held, at, by),
        Effect.gen(function* () {
          const found = yield* database
            .update(memory)
            .set({ [field]: isSet ? DateTime.formatIso(at) : null })
            .where(
              and(
                eq(memory.id, memoryId),
                isSet ? isNull(memory[field]) : isNotNull(memory[field]),
              ),
            )
            .returning({ id: memory.id })
            .pipe(Effect.orDie);

          if (found.length === 0) {
            return yield* new Raced();
          }
        }),
      ).pipe(Effect.catchTag("Raced", () => Effect.void));

      return yield* get(memoryId);
    });

    const forget = Effect.fn("MemoryStore.forget")((memoryId: MemoryId, by: Attribution) =>
      mark(memoryId, "forgottenAt", true, memoryForgotten, by),
    );

    const unforget = Effect.fn("MemoryStore.unforget")((memoryId: MemoryId, by: Attribution) =>
      mark(memoryId, "forgottenAt", false, memoryUnforgotten, by),
    );

    const check = Effect.fn("MemoryStore.check")(
      (memoryId: MemoryId, isCorrect: boolean, by: Attribution) =>
        mark(memoryId, "checkedAt", isCorrect, isCorrect ? memoryChecked : memoryUnchecked, by),
    );

    const remove = Effect.fn("MemoryStore.delete")(function* (memoryId: MemoryId, by: Attribution) {
      const at = yield* DateTime.now;
      const held = yield* get(memoryId);

      const deleted = write(
        memoryDeleted(held, at, by),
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

          // Deleted already, since it was read: one delete is recorded.
          if (found.length === 0) {
            return yield* new MemoryNotFound({ memoryId });
          }
        }),
      );

      // The log of latest writes beside the database still holds the rows: this empties it into the database, where
      // deleted rows are overwritten. It waits for a program that is reading the database, up to the time the
      // connection waits for any lock, and then leaves the log for the next delete.
      const emptied = database.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`).pipe(Effect.orDie);

      // Together, so a request that ends after the delete can't leave the words in the log.
      yield* Effect.uninterruptible(Effect.andThen(deleted, emptied));

      return held;
    });

    const readableIn = Effect.fn("MemoryStore.readableIn")(function* (
      projectId: ProjectId | undefined,
    ) {
      const rows = yield* database
        .select()
        .from(memory)
        .where(
          and(
            isNull(memory.forgottenAt),
            projectId === undefined
              ? isNull(memory.projectId)
              : or(isNull(memory.projectId), eq(memory.projectId, projectId)),
          ),
        )
        .orderBy(asc(memory.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }, Effect.orDie);

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(memory).orderBy(asc(memory.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("MemoryStore.list"));

    /** The state each memory is in, of those `among` picks. */
    const current = Effect.fnUntraced(function* (among: SQL, ...order: ReadonlyArray<SQL>) {
      // Ids sort by when they were made, so a memory's greatest is its newest.
      const newest = database
        .select({ id: max(memoryVersion.id) })
        .from(memoryVersion)
        .groupBy(memoryVersion.memoryId);

      const rows = yield* database
        .select({ ...getTableColumns(memoryVersion), checkedAt: memory.checkedAt })
        .from(memoryVersion)
        .innerJoin(memory, eq(memory.id, memoryVersion.memoryId))
        .where(and(among, inArray(memoryVersion.id, newest)))
        .orderBy(...order, desc(memoryVersion.id));

      return yield* Effect.forEach(rows, (row) => stateFromRow(withoutNulls(row)));
    }, Effect.orDie);

    const remembered = current(isNull(memory.forgottenAt)).pipe(
      Effect.withSpan("MemoryStore.remembered"),
    );

    const forgotten = current(isNotNull(memory.forgottenAt), desc(memory.forgottenAt)).pipe(
      Effect.withSpan("MemoryStore.forgotten"),
    );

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

    return MemoryStore.Service.of({
      remember,
      edit,
      forget,
      unforget,
      check,
      delete: remove,
      readableIn,
      list,
      remembered,
      forgotten,
      versions,
    });
  }),
);

export * as SqliteMemoryStore from "./memory-store.ts";
