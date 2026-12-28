import { ProjectStore } from "@goodbots/core/project-store";
import type { Attribution } from "@goodbots/domain/activity";
import { projectCreated, projectStatusSet } from "@goodbots/domain/activity";
import { Origins } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import { Project, ProjectNotFound } from "@goodbots/domain/project";
import { and, asc, eq, ne } from "drizzle-orm";
import { Data, DateTime, Effect, Layer, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { project as table } from "./schema.ts";

/** The status stands as asked for already. */
class Raced extends Data.TaggedError("Raced") {}

/** A project row: the domain project with its status's origins as JSON text. */
const ProjectRow = Schema.Struct({
  ...Project.fields,
  statusOrigins: Schema.optionalKey(Schema.fromJsonString(Origins)),
});

const toRow = Schema.encodeEffect(ProjectRow);

const fromRow = Schema.decodeUnknownEffect(ProjectRow);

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

      return yield* fromRow(withoutNulls(row)).pipe(Effect.orDie);
    });

    const setStatus = Effect.fn("ProjectStore.setStatus")(function* (
      projectId: ProjectId,
      status: string,
      origins: Origins | undefined,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;
      const { statusOrigins: _, ...held } = yield* get(projectId);

      const changed = Project.make({
        ...held,
        status,
        ...(origins !== undefined && { statusOrigins: origins }),
      });

      const row = yield* toRow(changed).pipe(Effect.orDie);

      yield* write(
        projectStatusSet(changed, at, by),
        Effect.gen(function* () {
          const found = yield* database
            .update(table)
            .set({ status, statusOrigins: row.statusOrigins ?? null })
            .where(and(eq(table.id, projectId), ne(table.status, status)))
            .returning({ id: table.id })
            .pipe(Effect.orDie);

          // An agent can repeat words it was given: they keep the origins they have.
          if (found.length === 0) {
            return yield* new Raced();
          }
        }),
      ).pipe(Effect.catchTag("Raced", () => Effect.void));

      return yield* get(projectId);
    });

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(table).orderBy(asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("ProjectStore.list"));

    return ProjectStore.Service.of({ add, get, setStatus, list });
  }),
);

export * as SqliteProjectStore from "./project-store.ts";
