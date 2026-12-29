import { sql } from "drizzle-orm";
import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun";
import { makeWithDefaults } from "drizzle-orm/effect-sqlite-bun";
import { readMigrationsFromRecord } from "drizzle-orm/migrator.utils";
import { migrate } from "drizzle-orm/sqlite-core/effect/session";
import { Array, Context, Effect, Layer, Option, Record, String } from "effect";
import { Backup } from "./backup.ts";

/** The one Drizzle instance every SQLite store queries. Private to this package. */
export class Service extends Context.Service<Service, EffectSQLiteBunDatabase>()(
  "@goodbots/database-sqlite/Drizzle",
) {}

/**
 * Every migration's SQL, keyed by its folder's name, which orders them and names each in the migrations table.
 * Bundled into the code at build time, so the server runs them without this package's folder beside it.
 */
const migrations = Record.mapKeys(
  import.meta.glob<string>("../drizzle/*/migration.sql", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
  // `../drizzle/<folder>/migration.sql`: the folder is the third segment.
  (path) => Option.getOrElse(Array.get(String.split(path, "/"), 2), () => path),
);

/** The names of the migrations the database has, none when it is empty. */
const applied = (database: Service["Service"]) =>
  Effect.gen(function* () {
    const tables = yield* database.all(
      sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'`,
    );

    if (Array.isReadonlyArrayEmpty(tables)) {
      return [];
    }

    const rows = yield* database.all<{ readonly name: string }>(
      sql`SELECT name FROM __drizzle_migrations ORDER BY name`,
    );

    return Array.map(rows, ({ name }) => name);
  });

/** A row `PRAGMA foreign_key_check` finds: one that points to a row that doesn't exist. */
interface Broken {
  readonly table: string;
  readonly rowid: number;
  readonly parent: string;
}

/**
 * Opens the database once: every pending migration, then foreign keys on. Migrations run first because they run in a
 * transaction, where SQLite ignores turning foreign keys off, and rebuilding a table others point to needs them off.
 * The migrations and the check that no row points nowhere share one transaction, so a migration that breaks a row
 * is undone and stops the open, as SQLite's own guide to changing a table does. A database with a migration this
 * goodbots doesn't have stops the open too: Drizzle would pass over it, and the stores would write what the newer
 * goodbots can't read. One that is behind is copied first. Needs a SqliteClient on `filename`.
 */
export const layer = ({ filename }: { readonly filename: string }) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const database = yield* makeWithDefaults();

      const names = yield* applied(database);
      const newer = Array.filter(names, (name) => !Record.has(migrations, name));

      if (Array.isReadonlyArrayNonEmpty(newer)) {
        return yield* Effect.die(
          new Error(
            `A newer goodbots changed this database (${Array.join(newer, ", ")}), and this one can't read it. The database stays as it was. Run the newer goodbots again, or put back a copy from before the update.`,
          ),
        );
      }

      const last = Array.last(names);
      const isBehind = Option.isSome(last) && names.length < Record.size(migrations);

      if (isBehind) {
        yield* Backup.make(database, filename, last.value);
      }

      yield* database.transaction(() =>
        Effect.gen(function* () {
          yield* migrate(readMigrationsFromRecord(migrations), database._.session);

          const broken = yield* database.all<Broken>(sql`PRAGMA foreign_key_check`);

          if (Array.isReadonlyArrayNonEmpty(broken)) {
            const named = Array.map(
              Array.take(broken, 5),
              ({ table, rowid, parent }) => `${table} row ${rowid} points to a missing ${parent}`,
            );

            return yield* Effect.die(
              new Error(
                `${broken.length} rows point to rows that don't exist, so the database stays as it was: ${Array.join(named, "; ")}.`,
              ),
            );
          }
        }),
      );

      if (isBehind) {
        yield* Backup.prune(filename);
      }

      yield* database.run(sql`PRAGMA foreign_keys = ON`);

      // A deleted row's bytes are overwritten, so what a deleted memory or file said isn't left in the file.
      yield* database.run(sql`PRAGMA secure_delete = ON`);

      return database;
    }),
  );

/**
 * Empties the log of latest writes beside the database into it: the log still holds deleted rows, which the database
 * overwrites. It waits for a program that is reading the database, up to the time the connection waits for any lock,
 * and then leaves the log for the next delete. Run it with the delete, uninterrupted, so a request that ends in
 * between can't leave the words in the log.
 */
export const emptyLog = (database: Service["Service"]) =>
  Effect.orDie(database.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`));

export * as Drizzle from "./drizzle.ts";
