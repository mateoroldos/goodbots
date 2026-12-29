import type { FileNotFound } from "@goodbots/domain/file";
import { FileId, FileRefused, maxFileBytes, StoredFile } from "@goodbots/domain/file";
import { Context, DateTime, Effect, Layer, Schedule } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { OutsideText } from "../tools/outside-text.ts";
import { FileReader } from "./file-reader.ts";
import { FileStore } from "./file-store.ts";

/** The files you give agents. */
export interface Interface {
  /** Reads and keeps a file, for a message you send later. One you never send is deleted after a day. */
  readonly add: (name: string, bytes: Uint8Array) => Effect.Effect<StoredFile, FileRefused>;
  readonly get: (fileId: FileId) => Effect.Effect<StoredFile, FileNotFound>;
  /** The file as it came. */
  readonly original: (fileId: FileId) => Effect.Effect<Uint8Array, FileNotFound>;
  /** One of the pictures a model is shown, counted from 0. */
  readonly picture: (fileId: FileId, at: number) => Effect.Effect<Uint8Array, FileNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Files") {}

/** `name` on one line, cut to what a file's name holds: whoever made the file can have named it. */
const nameFrom = (name: string) =>
  OutsideText.plain(name)
    .slice(0, 200)
    // Half of a pair cut in two is no character, and no name could be read with it.
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim() || "File";

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* FileStore.Service;
    const reader = yield* FileReader.Service;
    const random = yield* SecureRandom;

    const add = Effect.fn("Files.add")(function* (name: string, bytes: Uint8Array) {
      if (bytes.length === 0) {
        return yield* new FileRefused({ why: "empty" });
      }

      if (bytes.length > maxFileBytes) {
        return yield* new FileRefused({ why: "big" });
      }

      const { content, pictures } = yield* reader.read(bytes);

      const file = StoredFile.make({
        id: FileId.fromUuid(yield* random.uuidV7()),
        name: nameFrom(name),
        size: bytes.length,
        content,
        createdAt: yield* DateTime.now,
      });

      yield* store.add(file, bytes, pictures);

      return file;
    });

    const sweep = Effect.gen(function* () {
      yield* store.dropUnsent(DateTime.subtract(yield* DateTime.now, { days: 1 }));
    }).pipe(
      Effect.catchCause((cause) => Effect.logError("Files never sent are still kept", cause)),
    );

    yield* Effect.forkScoped(Effect.repeat(sweep, Schedule.spaced("1 hour")));

    return Service.of({ add, get: store.get, original: store.original, picture: store.picture });
  }),
);

export * as Files from "./files.ts";
