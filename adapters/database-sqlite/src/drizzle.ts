import { sql } from "drizzle-orm";
import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun";
import { makeWithDefaults } from "drizzle-orm/effect-sqlite-bun";
import { migrate } from "drizzle-orm/effect-sqlite-bun/migrator";
import { Context, Effect, Layer } from "effect";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The one Drizzle instance every SQLite store queries. Private to this package. */
export class Service extends Context.Service<Service, EffectSQLiteBunDatabase>()(
  "@goodbots/database-sqlite/Drizzle",
) {}

/**
 * Found through the package rather than this file: an app's build may bundle this module elsewhere,
 * while the folder stays in the package.
 */
const migrationsFolder = fileURLToPath(
  new URL(
    "drizzle",
    pathToFileURL(createRequire(import.meta.url).resolve("@goodbots/database-sqlite/package.json")),
  ),
);

/** Opens the database once: foreign keys on, then every pending migration. Needs a SqliteClient. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const database = yield* makeWithDefaults();

    yield* database.run(sql`PRAGMA foreign_keys = ON`);

    yield* migrate(database, { migrationsFolder });

    return database;
  }),
);

export * as Drizzle from "./drizzle.ts";
