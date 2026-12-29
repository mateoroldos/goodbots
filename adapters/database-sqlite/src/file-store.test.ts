import { chmodSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, it } from "@effect/vitest";
import { FileStore } from "@goodbots/core/file-store";
import { ThreadStore } from "@goodbots/core/thread-store";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { FileContent, FileId, FileNotFound, StoredFile } from "@goodbots/domain/file";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Effect, Schema } from "effect";
import { SqliteDatabase } from "./database.ts";
import { noon, randal, uuid } from "./test-fixtures.ts";

const photo = StoredFile.make({
  id: FileId.fromUuid(uuid(1)),
  name: "roof.jpg",
  size: 3,
  content: FileContent.cases.Picture.make({ mediaType: "image/jpeg", width: 2, height: 1 }),
  createdAt: noon,
});

const bytes = new Uint8Array([1, 2, 3]);

const read = { pictures: [bytes], text: "" };

/** Starts the nth thread, whose first message holds the photo. */
const send = Effect.fn(function* (n: number) {
  const threads = yield* ThreadStore.Service;
  const threadId = ThreadId.fromUuid(uuid(n));
  const turnId = TurnId.fromUuid(uuid(n));

  yield* threads.add(
    Thread.make({
      id: threadId,
      agentId: randal.id,
      title: "Roof",
      named: "message",
      createdAt: noon,
    }),
    { activityId: ActivityId.fromUuid(uuid(n)), actor: Actor.cases.You.make({}) },
  );

  yield* threads.queue(
    Turn.make({
      id: turnId,
      threadId,
      trigger: Trigger.cases.You.make({}),
      status: "queued",
      createdAt: noon,
      updatedAt: noon,
    }),
    Message.make({
      id: MessageId.fromUuid(uuid(n)),
      threadId,
      turnId,
      author: Author.cases.You.make({}),
      parts: [{ type: "file", fileId: photo.id, name: photo.name, content: photo.content }],
      createdAt: noon,
    }),
  );
});

it.effect("a second file with an id is a defect, and the first stays as it was", () =>
  Effect.gen(function* () {
    const files = yield* FileStore.Service;

    yield* files.add(photo, bytes, read);

    yield* Effect.exit(files.add(photo, new Uint8Array([9]), { pictures: [], text: "" }));

    assert.deepStrictEqual(yield* files.original(photo.id), bytes);
    assert.deepStrictEqual(yield* files.picture(photo.id, 0), bytes);
  }).pipe(Effect.provide(SqliteDatabase.layer({ filename: ":memory:" }))),
);

it.effect("a file goes with one thread's message, and with no other's", () =>
  Effect.gen(function* () {
    yield* FileStore.Service.use((files) => files.add(photo, bytes, read));
    yield* send(1);

    const refused = yield* Effect.flip(send(2));
    const unfinished = yield* ThreadStore.Service.use((threads) => threads.unfinished);

    assert.isTrue(Schema.is(FileNotFound)(refused));
    assert.deepStrictEqual(
      Array.map(unfinished, ({ threadId }) => threadId),
      [ThreadId.fromUuid(uuid(1))],
    );
  }).pipe(Effect.provide(SqliteDatabase.layer({ filename: ":memory:" }))),
);

it.effect("a file half deleted goes with no message, and the next clean-up finishes it", () => {
  const folder = mkdtempSync(join(tmpdir(), "goodbots-file-store-"));
  const own = join(folder, "files", photo.id);

  return Effect.gen(function* () {
    const files = yield* FileStore.Service;
    const clean = files.dropUnsent(DateTime.add(noon, { hours: 1 }));

    yield* files.add(photo, bytes, read);

    chmodSync(own, 0o500);
    yield* Effect.exit(clean);

    assert.isTrue(existsSync(own));
    assert.deepStrictEqual(
      yield* Effect.flip(files.get(photo.id)),
      new FileNotFound({ fileId: photo.id }),
    );
    assert.isTrue(Schema.is(FileNotFound)(yield* Effect.flip(send(1))));

    chmodSync(own, 0o700);
    yield* clean;

    assert.isFalse(existsSync(own));
  }).pipe(
    Effect.provide(SqliteDatabase.layer({ filename: join(folder, "goodbots.db") })),
    Effect.ensuring(Effect.sync(() => rmSync(folder, { recursive: true }))),
  );
});
