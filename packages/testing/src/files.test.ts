import { assert, it } from "@effect/vitest";
import { Files } from "@goodbots/core/files";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import type { FileId } from "@goodbots/domain/file";
import { FileNotFound, maxFileBytes } from "@goodbots/domain/file";
import { BunFileReader } from "@goodbots/file-reader/bun-file-reader";
import { Effect, Layer, Schedule } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";

const layer = Files.layer.pipe(
  Layer.provide([
    SqliteDatabase.layer({ filename: ":memory:" }),
    BunFileReader.layer,
    layerWebCrypto,
  ]),
);

/** A picture of one pixel. */
const gif = Uint8Array.fromBase64("R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==");

/** Waits until the file is gone: deleting takes real time, which the test's clock doesn't hold. */
const untilGone = (fileId: FileId) =>
  Files.Service.use((files) => Effect.flip(files.get(fileId))).pipe(
    Effect.retry({ schedule: Schedule.spaced("5 millis"), times: 400 }),
    TestClock.withLive,
  );

it.effect("keeps a file as it came, and deletes it after a day if you never sent it", () =>
  Effect.gen(function* () {
    const files = yield* Files.Service;
    const { id } = yield* files.add("roof.gif", gif);

    assert.deepStrictEqual(yield* files.original(id), gif);

    yield* TestClock.adjust("26 hours");

    const gone = new FileNotFound({ fileId: id });

    assert.deepStrictEqual(yield* untilGone(id), gone);
    assert.deepStrictEqual(yield* Effect.flip(files.original(id)), gone);
  }).pipe(Effect.provide(layer)),
);

it.effect("cuts a long name before a character it can't keep whole", () =>
  Effect.gen(function* () {
    const files = yield* Files.Service;
    const { id } = yield* files.add(`${"a".repeat(199)}🏠.gif`, gif);

    assert.strictEqual((yield* files.get(id)).name, "a".repeat(199));
  }).pipe(Effect.provide(layer)),
);

it.effect("refuses an empty file, and one larger than 20 MB", () =>
  Effect.gen(function* () {
    const files = yield* Files.Service;

    const whyNot = (size: number) =>
      Effect.map(Effect.flip(files.add("a", new Uint8Array(size))), ({ why }) => why);

    assert.strictEqual(yield* whyNot(0), "empty");
    assert.strictEqual(yield* whyNot(maxFileBytes + 1), "big");
  }).pipe(Effect.provide(layer)),
);
