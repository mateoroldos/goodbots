import { ProjectStore } from "@goodbots/core/project-store";
import type { ActivityId, Attribution } from "@goodbots/domain/activity";
import {
  linkChanged,
  projectCreated,
  projectStatusChecked,
  projectStatusSet,
  projectStatusSetAgain,
  projectStatusUnchecked,
} from "@goodbots/domain/activity";
import type { LinkChange, LinkId } from "@goodbots/domain/link";
import { Link, LinkNotFound } from "@goodbots/domain/link";
import { Origins } from "@goodbots/domain/origin";
import type { ProjectId, StatusWriting } from "@goodbots/domain/project";
import { Project, ProjectNotFound, StatusChanged } from "@goodbots/domain/project";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Option } from "effect";
import { Data, DateTime, Effect, Layer, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { requireProject, withoutNulls } from "./rows.ts";
import { link as linkTable, project as table } from "./schema.ts";

/** What a write asks for stands already, or isn't what was read: it writes nothing. */
class Raced extends Data.TaggedError("Raced") {}

/** A project row: the domain project with its status's origins, and who wrote it, as JSON text. */
const ProjectRow = Schema.Struct({
  ...Project.fields,
  statusOrigins: Schema.optionalKey(Schema.fromJsonString(Origins)),
  statusWritten: Schema.optionalKey(Schema.fromJsonString(Project.fields.statusWritten.schema)),
});

const toRow = Schema.encodeEffect(ProjectRow);

const fromRow = Schema.decodeUnknownEffect(ProjectRow);

/** A link row: the domain link with its origins as JSON text. */
const LinkRow = Schema.Struct({
  ...Link.fields,
  origins: Schema.optionalKey(Schema.fromJsonString(Origins)),
});

const linkToRow = Schema.encodeEffect(LinkRow);

const linkFromRow = Schema.decodeUnknownEffect(LinkRow);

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

    const links = Effect.fn("ProjectStore.links")(function* (projectId: ProjectId) {
      const rows = yield* database
        .select()
        .from(linkTable)
        .where(eq(linkTable.projectId, projectId))
        .orderBy(asc(linkTable.id));

      return yield* Effect.forEach(rows, (row) => linkFromRow(withoutNulls(row)));
    }, Effect.orDie);

    const addLink = Effect.fn("ProjectStore.addLink")(function* (link: Link, by: Attribution) {
      const row = yield* linkToRow(link).pipe(Effect.orDie);

      yield* write(
        linkChanged(link, "added", link.createdAt, by),
        Effect.gen(function* () {
          yield* requireProject(database, link.projectId);
          yield* database.insert(linkTable).values(row).pipe(Effect.orDie);
        }),
      );
    });

    const getLink = Effect.fnUntraced(function* (linkId: LinkId) {
      const [row] = yield* database
        .select()
        .from(linkTable)
        .where(eq(linkTable.id, linkId))
        .pipe(Effect.orDie);

      if (row === undefined) {
        return yield* new LinkNotFound({ linkId });
      }

      return yield* linkFromRow(withoutNulls(row)).pipe(Effect.orDie);
    });

    const changeLink = Effect.fn("ProjectStore.changeLink")(function* (
      linkId: LinkId,
      change: (held: Link) => Option.Option<{ readonly to: Link; readonly change: LinkChange }>,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;

      return yield* write(
        ({ to, change }) => linkChanged(to, change, at, by),
        Effect.gen(function* () {
          const changed = yield* Effect.fromOption(change(yield* getLink(linkId))).pipe(
            Effect.mapError(() => new Raced()),
          );

          const {
            origins = null,
            changedIn = null,
            removedAt = null,
            ...row
          } = yield* linkToRow(changed.to).pipe(Effect.orDie);

          yield* database
            .update(linkTable)
            .set({ ...row, origins, changedIn, removedAt })
            .where(eq(linkTable.id, linkId))
            .pipe(Effect.orDie);

          return changed;
        }),
      ).pipe(
        Effect.map(({ to }) => to),
        Effect.catchTag("Raced", () => getLink(linkId)),
      );
    });

    return ProjectStore.Service.of({
      add,
      get,
      setStatus,
      checkStatus,
      list,
      links,
      addLink,
      changeLink,
    });
  }),
);

export * as SqliteProjectStore from "./project-store.ts";
