import {
  chmodSync,
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Database } from "bun:sqlite";
import { sql } from "drizzle-orm";
import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun";
import { Array, Cause, Effect, Order } from "effect";

/** How many copies stay: enough to go back past an update whose trouble showed late. */
const kept = 3;

/** A copy's name: the last migration in it, which starts with its time, so names sort by age. */
const copyName = /^\d{14}_\w+\.sqlite$/;

const folderOf = (filename: string) => join(dirname(filename), "backups");

/**
 * Copies the database at `filename`, whose last migration is `last`, into `backups/` beside it, readable only by you.
 * `VACUUM INTO` takes in the latest writes, which a copy of the file alone would miss, and leaves out deleted rows. The
 * copy takes its name once it is whole and checked. One of the same migration is replaced, so starts that fail again
 * and again don't fill the disk. When it can't be made, it stops the open, before anything changed.
 */
export const make = Effect.fnUntraced(
  function* (database: EffectSQLiteBunDatabase, filename: string, last: string) {
    const folder = folderOf(filename);
    const copy = join(folder, `${last}.sqlite`);
    const partial = `${copy}.partial`;

    yield* Effect.gen(function* () {
      yield* Effect.sync(() => {
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        rmSync(partial, { force: true });
        // The SQLite of macOS refuses a file that exists, even an empty one, so the folder keeps others out meanwhile.
        chmodSync(folder, 0o700);
      });

      yield* database.run(sql`VACUUM INTO ${partial}`);

      yield* Effect.sync(() => {
        chmodSync(partial, 0o600);
        check(partial);
        flush(partial);
        renameSync(partial, copy);
        flush(folder);
      });
    }).pipe(Effect.ensuring(Effect.sync(() => rmSync(partial, { force: true }))));

    yield* Effect.logInfo(`Copied the database to ${copy} before updating it.`);
  },
  Effect.catchCause((cause) =>
    Effect.die(
      new Error(
        "goodbots couldn't copy the database before updating it, so it didn't start. The database stays as it was.",
        // The error alone: a start that fails prints it, and not a whole Cause.
        { cause: Cause.squash(cause) },
      ),
    ),
  ),
);

/** Deletes all but the newest copies, and nothing else in the folder. It never stops the open: the update is done. */
export const prune = (filename: string) =>
  Effect.sync(() => {
    const folder = folderOf(filename);
    const copies = readdirSync(folder).filter((name) => copyName.test(name));

    for (const name of Array.dropRight(Array.sort(copies, Order.String), kept)) {
      rmSync(join(folder, name));
    }
  }).pipe(Effect.catchDefect((defect) => Effect.logWarning("Couldn't delete old backups", defect)));

const check = (path: string) => {
  const copy = new Database(path, { readonly: true });

  try {
    const found = copy.query("PRAGMA integrity_check").values().flat();

    if (found.length !== 1 || found[0] !== "ok") {
      throw new Error(`The copy is broken: ${found.join("; ")}`);
    }
  } finally {
    copy.close();
  }
};

/** Has the system write what it holds of a file or a folder, so a power cut can't leave a name with nothing in it. */
const flush = (path: string) => {
  const opened = openSync(path, "r");

  try {
    fsyncSync(opened);
  } finally {
    closeSync(opened);
  }
};

export * as Backup from "./backup.ts";
