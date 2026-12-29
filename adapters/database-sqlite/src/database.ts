import { chmodSync, closeSync, openSync } from "node:fs";
import { BunServices } from "@effect/platform-bun";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Database, SQLiteError } from "bun:sqlite";
import { Config, Effect, FileSystem, Layer, Path } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { SqliteApprovalStore } from "./approval-store.ts";
import { SqliteDeviceStore } from "./device-store.ts";
import { SqlitePasskeyStore } from "./passkey-store.ts";
import { SqliteChannelStore } from "./channel-store.ts";
import { Drizzle } from "./drizzle.ts";
import { SqliteFileStore } from "./file-store.ts";
import { SqliteMemoryStore } from "./memory-store.ts";
import { SqliteProjectStore } from "./project-store.ts";
import { SqliteScheduleStore } from "./schedule-store.ts";
import { SqliteThreadStore } from "./thread-store.ts";

export interface Options {
  /** A path, or `:memory:` for a database that lives as long as the layer. */
  readonly filename: string;
}

/**
 * Makes this process the database's only goodbots, for as long as the layer lives, or stops the open at once. The lock
 * is SQLite's own, on an empty file beside the database, so other tools can still read the database itself. The system
 * drops it however the process ends. The file stays: deleting it could take it from under a goodbots that just started.
 */
const onlyOne = ({ filename }: Options) =>
  filename === ":memory:"
    ? Layer.empty
    : Layer.effectDiscard(
        Effect.gen(function* () {
          const lock = yield* Effect.acquireRelease(
            Effect.sync(() => new Database(`${filename}.lock`)),
            (opened) => Effect.sync(() => opened.close()),
          );

          yield* Effect.sync(() => lock.run("BEGIN EXCLUSIVE")).pipe(
            Effect.catchDefect((defect) =>
              Effect.die(
                defect instanceof SQLiteError && defect.code === "SQLITE_BUSY"
                  ? new Error(`Another goodbots is running on ${filename}. Stop it first.`)
                  : defect,
              ),
            ),
          );
        }),
      );

/**
 * Lets no other user of this computer read the database, which holds what the pages ask you to sign in for. SQLite gives
 * the files it adds beside it the same mode.
 */
const yoursAlone = ({ filename }: Options) =>
  filename === ":memory:"
    ? Layer.empty
    : Layer.effectDiscard(
        Effect.sync(() => {
          closeSync(openSync(filename, "a", 0o600));
          // One that was there keeps its own mode.
          chmodSync(filename, 0o600);
        }),
      );

/** The folder of files, beside the database; one that lives as long as the layer for `:memory:`. */
const filesOf = ({ filename }: Options) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    return filename === ":memory:"
      ? yield* fileSystem.makeTempDirectoryScoped({ prefix: "goodbots-files-" })
      : path.resolve(path.dirname(filename), "files");
  }).pipe(Effect.orDie);

/** Every core store on one SQLite file, migrated on open, and the files beside it. Drizzle and the client stay inside. */
export const layer = (options: Options) =>
  Layer.mergeAll(
    SqliteProjectStore.layer,
    SqliteThreadStore.layer,
    SqliteApprovalStore.layer,
    SqliteMemoryStore.layer,
    SqliteDeviceStore.layer,
    SqlitePasskeyStore.layer,
    SqliteChannelStore.layer,
    SqliteScheduleStore.layer,
    SqliteFileStore.layer(filesOf(options)),
    SqliteActivityLog.layer,
  ).pipe(
    Layer.provide(BunServices.layer),
    Layer.provide(SqliteActivityLog.Writer.layer),
    Layer.provide(Drizzle.layer(options)),
    Layer.provide(SqliteClient.layer(options)),
    Layer.provide(yoursAlone(options)),
    // Held before the file is opened, so a second goodbots changes nothing in it.
    Layer.provide(onlyOne(options)),
    Layer.orDie,
  );

/** `layer`, with its options read from config. */
export const layerConfig = (options: Config.Wrap<Options>) =>
  Layer.unwrap(
    Effect.gen(function* () {
      return layer(yield* Config.unwrap(options));
    }),
  );

export * as SqliteDatabase from "./database.ts";
