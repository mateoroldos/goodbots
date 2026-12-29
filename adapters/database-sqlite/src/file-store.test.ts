import { chmodSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, it } from "@effect/vitest";
import { FileStore } from "@goodbots/core/file-store";
import { FileContent, FileId, FileNotFound, StoredFile } from "@goodbots/domain/file";
import { DateTime, Effect } from "effect";
import { SqliteDatabase } from "./database.ts";
import { noon, uuid } from "./test-fixtures.ts";

const photo = StoredFile.make({
  id: FileId.fromUuid(uuid(1)),
  name: "roof.jpg",
  size: 3,
  content: FileContent.cases.Picture.make({ mediaType: "image/jpeg", width: 2, height: 1 }),
  createdAt: noon,
});

const bytes = new Uint8Array([1, 2, 3]);

it.effect("a second file with an id is a defect, and the first stays as it was", () =>
  Effect.gen(function* () {
    const files = yield* FileStore.Service;

    yield* files.add(photo, bytes, [bytes]);

    yield* Effect.exit(files.add(photo, new Uint8Array([9]), []));

    assert.deepStrictEqual(yield* files.original(photo.id), bytes);
    assert.deepStrictEqual(yield* files.picture(photo.id, 0), bytes);
  }).pipe(Effect.provide(SqliteDatabase.layer({ filename: ":memory:" }))),
);

it.effect("a file half deleted is gone, and the next clean-up finishes it", () => {
  const folder = mkdtempSync(join(tmpdir(), "goodbots-file-store-"));
  const own = join(folder, "files", photo.id);

  return Effect.gen(function* () {
    const files = yield* FileStore.Service;
    const clean = files.dropUnsent(DateTime.add(noon, { hours: 1 }));

    yield* files.add(photo, bytes, []);

    chmodSync(own, 0o500);
    yield* Effect.exit(clean);

    assert.isTrue(existsSync(own));
    assert.deepStrictEqual(
      yield* Effect.flip(files.get(photo.id)),
      new FileNotFound({ fileId: photo.id }),
    );

    chmodSync(own, 0o700);
    yield* clean;

    assert.isFalse(existsSync(own));
  }).pipe(
    Effect.provide(SqliteDatabase.layer({ filename: join(folder, "goodbots.db") })),
    Effect.ensuring(Effect.sync(() => rmSync(folder, { recursive: true }))),
  );
});
