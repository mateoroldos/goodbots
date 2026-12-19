import { ProjectStore } from "@goodbots/core/project-store";
import type { Attribution } from "@goodbots/domain/activity";
import { projectCreated, projectStatusSet } from "@goodbots/domain/activity";
import type { ProjectId } from "@goodbots/domain/project";
import { Project, ProjectNotFound } from "@goodbots/domain/project";
import { asc, eq } from "drizzle-orm";
import { DateTime, Effect, Layer, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { project as table } from "./schema.ts";

const toRow = Schema.encodeEffect(Project);

const fromRow = Schema.decodeUnknownEffect(Project);

export const layer = Layer.effect(
  ProjectStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    const add = Effect.fn("ProjectStore.add")(function* (value: Project, by: Attribution) {
      const row = yield* toRow(value).pipe(Effect.orDie);

      yield* write(
        projectCreated(value, by),
        database.insert(table).values(row).pipe(Effect.orDie),
      );
    });

    const get = Effect.fn("ProjectStore.get")(function* (projectId: ProjectId) {
      const [row] = yield* database
        .select()
        .from(table)
        .where(eq(table.id, projectId))
        .pipe(Effect.orDie);

      if (row === undefined) {
        return yield* new ProjectNotFound({ projectId });
      }

      return yield* fromRow(row).pipe(Effect.orDie);
    });

    const setStatus = Effect.fn("ProjectStore.setStatus")(function* (
      projectId: ProjectId,
      status: string,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;
      const changed = Project.make({ ...(yield* get(projectId)), status });

      yield* write(
        projectStatusSet(changed, at, by),
        database.update(table).set({ status }).where(eq(table.id, projectId)).pipe(Effect.orDie),
      );

      return changed;
    });

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(table).orderBy(asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(row));
    }).pipe(Effect.orDie, Effect.withSpan("ProjectStore.list"));

    return ProjectStore.Service.of({ add, get, setStatus, list });
  }),
);

export * as SqliteProjectStore from "./project-store.ts";
