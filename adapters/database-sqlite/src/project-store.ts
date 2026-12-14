import { ProjectStore } from "@goodbots/core/project-store";
import type { Attribution } from "@goodbots/domain/activity";
import { projectCreated } from "@goodbots/domain/activity";
import { Project } from "@goodbots/domain/project";
import { asc } from "drizzle-orm";
import { Effect, Layer, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { project as table } from "./schema.ts";

const toRow = Schema.encodeEffect(Project);

const fromRow = Schema.decodeUnknownEffect(Project);

export const layer = Layer.effect(
  ProjectStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;

    const add = Effect.fn("ProjectStore.add")(function* (value: Project, by: Attribution) {
      const row = yield* toRow(value).pipe(Effect.orDie);

      yield* SqliteActivityLog.write(
        database,
        projectCreated(value, by),
        database.insert(table).values(row).pipe(Effect.orDie),
      );
    });

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(table).orderBy(asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(row));
    }).pipe(Effect.orDie, Effect.withSpan("ProjectStore.list"));

    return ProjectStore.Service.of({ add, list });
  }),
);

export * as SqliteProjectStore from "./project-store.ts";
