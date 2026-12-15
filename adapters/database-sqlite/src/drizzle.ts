import { sql } from "drizzle-orm";
import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun";
import { makeWithDefaults } from "drizzle-orm/effect-sqlite-bun";
import { readMigrationsFromRecord } from "drizzle-orm/migrator.utils";
import { migrate } from "drizzle-orm/sqlite-core/effect/session";
import { Array, Context, Effect, Layer, Option, Record, String } from "effect";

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

/** Opens the database once: foreign keys on, then every pending migration. Needs a SqliteClient. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const database = yield* makeWithDefaults();

    yield* database.run(sql`PRAGMA foreign_keys = ON`);

    yield* migrate(readMigrationsFromRecord(migrations), database._.session);

    return database;
  }),
);

export * as Drizzle from "./drizzle.ts";
