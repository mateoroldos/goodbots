import { ProjectStore } from "@goodbots/core/project-store";
import type { Attribution } from "@goodbots/domain/activity";
import {
  projectCreated,
  projectStatusChecked,
  projectStatusSaidAgain,
  projectStatusSet,
  projectStatusUnchecked,
} from "@goodbots/domain/activity";
import { Origins } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import { Project, ProjectNotFound, StatusChanged, StatusSaid } from "@goodbots/domain/project";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { Data, DateTime, Effect, Layer, Predicate, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { project as table } from "./schema.ts";

/** The status stands as asked for already, or isn't the one that was read. */
class Raced extends Data.TaggedError("Raced") {}

/** A project row: the domain project with its status's origins, and who said it when, as JSON text. */
const ProjectRow = Schema.Struct({
  ...Project.fields,
  statusOrigins: Schema.optionalKey(Schema.fromJsonString(Origins)),
  statusWritten: Schema.optionalKey(Schema.fromJsonString(StatusSaid)),
  statusSaidAgain: Schema.optionalKey(Schema.fromJsonString(StatusSaid)),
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
      written: Omit<StatusSaid, "by"> | undefined,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;

      const said = StatusSaid.make({ at, ...written, by: by.actor });

      const attempt = Effect.gen(function* () {
        const current = yield* get(projectId);

        // The words goodbots gave a new project are nobody's until someone says them.
        const last = current.statusSaidAgain ?? current.statusWritten;
        const isAgain = current.status === status && last !== undefined;

        // One you approved late may have been written before the last.
        const isLast = isAgain && DateTime.isGreaterThanOrEqualTo(said.at, last.at);

        const changed = isAgain
          ? Project.make({ ...current, ...(isLast && { statusSaidAgain: said }) })
          : Project.make({
              ...Struct.pick(current, ["id", "title", "createdAt"]),
              status,
              statusWritten: said,
              ...(origins !== undefined && { statusOrigins: origins }),
            });

        const row = yield* toRow(changed).pipe(Effect.orDie);

        yield* write(
          (isAgain ? projectStatusSaidAgain : projectStatusSet)(changed, at, by),
          Effect.gen(function* () {
            const found = yield* database
              .update(table)
              .set({
                statusSaidAgain: row.statusSaidAgain ?? null,
                // An agent can repeat words it was given: they keep who wrote them, their origins, and your word on them.
                ...(!isAgain && {
                  status,
                  statusWritten: row.statusWritten ?? null,
                  statusOrigins: row.statusOrigins ?? null,
                  statusCheckedAt: null,
                }),
              })
              .where(and(eq(table.id, projectId), eq(table.status, current.status)))
              .returning({ id: table.id })
              .pipe(Effect.orDie);

            if (found.length === 0) {
              return yield* new Raced();
            }
          }),
        );
      });

      // Another status landed since the read: it decides whether these words are new.
      yield* attempt.pipe(
        Effect.retry({ while: Predicate.isTagged("Raced") }),
        Effect.catchTag("Raced", Effect.die),
      );

      return yield* get(projectId);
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
