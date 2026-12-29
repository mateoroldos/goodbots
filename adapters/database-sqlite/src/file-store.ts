import { FileStore } from "@goodbots/core/file-store";
import type { Attribution } from "@goodbots/domain/activity";
import { fileDeleted } from "@goodbots/domain/activity";
import { FileContent, FileId, FileNotFound, StoredFile } from "@goodbots/domain/file";
import { ProjectId } from "@goodbots/domain/project";
import type { Scope } from "effect";
import { and, asc, desc, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { DateTime, Effect, FileSystem, Layer, Option, Path, Predicate, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { dropDeleted } from "./message-rows.ts";
import { withoutNulls } from "./rows.ts";
import { file, thread } from "./schema.ts";

/** A file row: the domain file with its content as JSON text. */
const FileRow = Schema.Struct({
  ...StoredFile.fields,
  content: Schema.fromJsonString(FileContent),
});

const toRow = Schema.encodeEffect(FileRow);

const fromRow = Schema.decodeUnknownEffect(FileRow);

/** The rows in the database, and the bytes in `folder`: one folder per file, which only goodbots' user can read. */
export const layer = (
  folder: Effect.Effect<string, never, FileSystem.FileSystem | Path.Path | Scope.Scope>,
) =>
  Layer.effect(
    FileStore.Service,
    Effect.gen(function* () {
      const database = yield* Drizzle.Service;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const files = yield* folder;
      const { write: record } = yield* SqliteActivityLog.Writer;

      const folderOf = (fileId: FileId) => path.join(files, fileId);

      const write = (at: string, bytes: Uint8Array) =>
        fileSystem.writeFile(at, bytes, { mode: 0o600 });

      const read = (fileId: FileId, name: string) =>
        fileSystem
          .readFile(path.join(folderOf(fileId), name))
          .pipe(
            Effect.catchTag("PlatformError", (error) =>
              Predicate.isTagged(error.reason, "NotFound")
                ? new FileNotFound({ fileId })
                : Effect.die(error),
            ),
          );

      /** Before the row: a stop in between leaves a row to delete again, never bytes nothing names. */
      const removeBytes = (fileId: FileId) =>
        fileSystem.remove(folderOf(fileId), { recursive: true, force: true }).pipe(Effect.orDie);

      const remove = Effect.fnUntraced(function* (fileId: FileId) {
        yield* removeBytes(fileId);
        yield* database.delete(file).where(eq(file.id, fileId));
      }, Effect.orDie);

      const get = Effect.fn("FileStore.get")(function* (fileId: FileId) {
        const [row] = yield* database
          .select()
          .from(file)
          .where(and(eq(file.id, fileId), isNull(file.expired)))
          .pipe(Effect.orDie);

        return row === undefined
          ? yield* new FileNotFound({ fileId })
          : yield* fromRow(withoutNulls(row)).pipe(Effect.orDie);
      });

      const deleteOne = Effect.fn("FileStore.delete")(function* (fileId: FileId, by: Attribution) {
        const at = yield* DateTime.now;
        const stored = yield* get(fileId);
        const { threadId } = stored;

        const [sentIn] =
          threadId === undefined
            ? []
            : yield* database
                .select({ projectId: thread.projectId })
                .from(thread)
                .where(eq(thread.id, threadId))
                .pipe(Effect.orDie);

        const projectId = Option.getOrUndefined(
          Option.map(Option.fromNullishOr(sentIn?.projectId), (id) => ProjectId.make(id)),
        );

        const deleted = record(
          fileDeleted(stored, projectId, at, by),
          Effect.gen(function* () {
            const found = yield* database
              .delete(file)
              .where(eq(file.id, fileId))
              .returning({ id: file.id })
              .pipe(Effect.orDie);

            // Deleted already, since it was read: one delete is recorded.
            if (found.length === 0) {
              return yield* new FileNotFound({ fileId });
            }

            if (threadId !== undefined) {
              yield* dropDeleted(database, threadId);
            }
          }),
        );

        yield* Effect.uninterruptible(
          removeBytes(fileId).pipe(
            Effect.andThen(deleted),
            Effect.andThen(Drizzle.emptyLog(database)),
          ),
        );
      });

      const add: FileStore.Interface["add"] = Effect.fn("FileStore.add")(function* (
        value,
        original,
        { pictures, text },
      ) {
        const row = yield* toRow(value);
        const own = folderOf(value.id);

        // Before its bytes: what a stop in between leaves goes as a file you never sent does.
        yield* database.insert(file).values(row);

        yield* Effect.gen(function* () {
          yield* fileSystem.makeDirectory(own, { recursive: true, mode: 0o700 });
          yield* write(path.join(own, "original"), original);

          yield* Effect.forEach(pictures, (picture, at) =>
            write(path.join(own, `picture-${at}`), picture),
          );

          yield* write(path.join(own, "text"), new TextEncoder().encode(text));
        }).pipe(Effect.onError(() => Effect.ignoreCause(remove(value.id))));
      }, Effect.orDie);

      return FileStore.Service.of({
        add,
        get,
        delete: deleteOne,
        sent: Effect.gen(function* () {
          const rows = yield* database
            .select()
            .from(file)
            .where(isNotNull(file.threadId))
            .orderBy(desc(file.id));

          return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
        }).pipe(Effect.orDie, Effect.withSpan("FileStore.sent")),
        sentIn: Effect.fn("FileStore.sentIn")(function* (threadId) {
          const rows = yield* database
            .select()
            .from(file)
            .where(eq(file.threadId, threadId))
            .orderBy(asc(file.id));

          return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
        }, Effect.orDie),
        original: (fileId) => read(fileId, "original"),
        picture: (fileId, at) => read(fileId, `picture-${at}`),
        text: (fileId) =>
          Effect.map(read(fileId, "text"), (bytes) => new TextDecoder().decode(bytes)),
        dropUnsent: Effect.fn("FileStore.dropUnsent")(function* (before) {
          yield* database
            .update(file)
            .set({ expired: true })
            .where(and(isNull(file.threadId), lt(file.createdAt, DateTime.formatIso(before))));

          // With them, any a stop left half deleted.
          const rows = yield* database
            .select({ id: file.id })
            .from(file)
            .where(isNotNull(file.expired));

          yield* Effect.forEach(rows, ({ id }) => remove(FileId.make(id)));
        }, Effect.orDie),
      });
    }),
  );

export * as SqliteFileStore from "./file-store.ts";
