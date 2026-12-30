import { ProjectStore } from "@goodbots/core/project-store";
import type { ActivityId, Attribution } from "@goodbots/domain/activity";
import {
  projectCreated,
  projectStatusChecked,
  projectStatusSet,
  projectStatusSetAgain,
  projectStatusUnchecked,
} from "@goodbots/domain/activity";
import { Origins } from "@goodbots/domain/origin";
import type { ProjectId, StatusWriting } from "@goodbots/domain/project";
import { Project, ProjectNotFound, StatusChanged } from "@goodbots/domain/project";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { Data, DateTime, Effect, Layer, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { project as table } from "./schema.ts";

/** The status stands as asked for already, or isn't the one that was read. */
class Raced extends Data.TaggedError("Raced") {}

/** A project row: the domain project with its status's origins, and who wrote it, as JSON text. */
const ProjectRow = Schema.Struct({
  ...Project.fields,
  statusOrigins: Schema.optionalKey(Schema.fromJsonString(Origins)),
  statusWritten: Schema.optionalKey(Schema.fromJsonString(Project.fields.statusWritten.schema)),
});

const toRow = Schema.encodeEffect(ProjectRow);

const fromRow = Schema.decodeUnknownEffect(ProjectRow);

/** Who wrote a status, once `writing` writes it again. One you approved late may have been written before the last. */
const writtenAgain = (
  written: NonNullable<Project["statusWritten"]>,
  writing: StatusWriting,
): typeof written => {
  const { first, again = first } = written;

  return DateTime.isGreaterThanOrEqualTo(writing.at, again.at)
    ? { first, again: writing }
    : written;
};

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
      writing: StatusWriting,
      activityId: ActivityId,
    ) {
      const at = yield* DateTime.now;
      const by = { activityId, actor: writing.by };

      const { project } = yield* write(
        ({ project, isAgain }) =>
          (isAgain ? projectStatusSetAgain : projectStatusSet)(project, at, by),
        Effect.gen(function* () {
          const current = yield* get(projectId);

          const { statusWritten } = current;

          // The words goodbots gave a new project are nobody's until an agent writes them.
          const isAgain = current.status === status && statusWritten !== undefined;

          // An agent can repeat words it was given: they keep who wrote them first, their origins, and your word on them.
          const project = isAgain
            ? Project.make({ ...current, statusWritten: writtenAgain(statusWritten, writing) })
            : Project.make({
                ...Struct.pick(current, ["id", "title", "createdAt"]),
                status,
                statusWritten: { first: writing },
                ...(origins !== undefined && { statusOrigins: origins }),
              });

          const row = yield* toRow(project).pipe(Effect.orDie);

          yield* database
            .update(table)
            .set({
              status: row.status,
              statusOrigins: row.statusOrigins ?? null,
              statusCheckedAt: row.statusCheckedAt ?? null,
              statusWritten: row.statusWritten ?? null,
            })
            .where(eq(table.id, projectId))
            .pipe(Effect.orDie);

          return { project, isAgain };
        }),
      );

      return project;
    });

    const checkStatus = Effect.fn("ProjectStore.checkStatus")(function* (
      projectId: ProjectId,
      status: string,
      isCorrect: boolean,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;
      const { statusCheckedAt: _, ...held } = yield* get(projectId);

      const marked = Project.make({ ...held, status, ...(isCorrect && { statusCheckedAt: at }) });
      const row = yield* toRow(marked).pipe(Effect.orDie);

      yield* write(
        (isCorrect ? projectStatusChecked : projectStatusUnchecked)(marked, at, by),
        Effect.gen(function* () {
          const found = yield* database
            .update(table)
            .set({ statusCheckedAt: row.statusCheckedAt ?? null })
            .where(
              and(
                eq(table.id, projectId),
                eq(table.status, status),
                isCorrect ? isNull(table.statusCheckedAt) : isNotNull(table.statusCheckedAt),
              ),
            )
            .returning({ id: table.id })
            .pipe(Effect.orDie);

          if (found.length === 0) {
            return yield* new Raced();
          }
        }),
      ).pipe(Effect.catchTag("Raced", () => Effect.void));

      const current = yield* get(projectId);

      return current.status === status ? current : yield* new StatusChanged({ projectId });
    });

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(table).orderBy(asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("ProjectStore.list"));

    return ProjectStore.Service.of({ add, get, setStatus, checkStatus, list });
  }),
);

export * as SqliteProjectStore from "./project-store.ts";
