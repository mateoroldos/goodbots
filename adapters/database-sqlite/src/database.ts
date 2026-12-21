import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Config, Effect, Layer } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { SqliteApprovalStore } from "./approval-store.ts";
import { Drizzle } from "./drizzle.ts";
import { SqliteMemoryStore } from "./memory-store.ts";
import { SqliteProjectStore } from "./project-store.ts";
import { SqliteThreadStore } from "./thread-store.ts";

export interface Options {
  /** A path, or `:memory:` for a database that lives as long as the layer. */
  readonly filename: string;
}

/** Every core store on one SQLite file, migrated on open. Drizzle and the client stay inside. */
export const layer = (options: Options) =>
  Layer.mergeAll(
    SqliteProjectStore.layer,
    SqliteThreadStore.layer,
    SqliteApprovalStore.layer,
    SqliteMemoryStore.layer,
    SqliteActivityLog.layer,
  ).pipe(
    Layer.provide(SqliteActivityLog.Writer.layer),
    Layer.provide(Drizzle.layer),
    Layer.provide(SqliteClient.layer(options)),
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
