import { FileStore } from "@goodbots/core/file-store";
import { FileContent, FileId, FileNotFound, StoredFile } from "@goodbots/domain/file";
import type { Scope } from "effect";
import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { DateTime, Effect, FileSystem, Layer, Path, Predicate, Schema } from "effect";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { file } from "./schema.ts";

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

      /** The row goes last: a stop in between leaves one to delete again, never bytes no row names. */
      const remove = Effect.fnUntraced(function* (fileId: FileId) {
        yield* fileSystem.remove(folderOf(fileId), { recursive: true, force: true });
        yield* database.delete(file).where(eq(file.id, fileId));
      }, Effect.orDie);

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
        get: Effect.fn("FileStore.get")(function* (fileId) {
          const [row] = yield* database
            .select()
            .from(file)
            .where(and(eq(file.id, fileId), isNull(file.expired)))
            .pipe(Effect.orDie);

          return row === undefined
            ? yield* new FileNotFound({ fileId })
            : yield* fromRow(withoutNulls(row)).pipe(Effect.orDie);
        }),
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
