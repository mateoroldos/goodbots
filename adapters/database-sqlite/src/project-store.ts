import { ProjectStore } from "@goodbots/core/project-store";
import type { Activity, ActivityId, Attribution } from "@goodbots/domain/activity";
import {
  linkChanged,
  projectCreated,
  projectStatusChecked,
  projectStatusSet,
  projectStatusSetAgain,
  projectStatusUnchecked,
  taskChanged,
} from "@goodbots/domain/activity";
import type { LinkChange, LinkId } from "@goodbots/domain/link";
import { Link, LinkNotFound } from "@goodbots/domain/link";
import { Origins } from "@goodbots/domain/origin";
import type { ProjectId, StatusWriting, TaskLayout } from "@goodbots/domain/project";
import { Project, ProjectNotFound, StatusChanged } from "@goodbots/domain/project";
import type { TaskChange, TaskId } from "@goodbots/domain/task";
import { Task, TaskNotFound } from "@goodbots/domain/task";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Option } from "effect";
import { Data, DateTime, Effect, Layer, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { requireProject, withoutNulls } from "./rows.ts";
import { link as linkTable, project as table, task as taskTable } from "./schema.ts";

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

/** A task row: the domain task with its origins and what Undo gives back as JSON text. */
const TaskRow = Schema.Struct({
  ...Task.fields,
  origins: Schema.optionalKey(Schema.fromJsonString(Origins)),
  undo: Schema.optionalKey(Schema.fromJsonString(Task.fields.undo.schema)),
});

const taskToRow = Schema.encodeEffect(TaskRow);

const taskFromRow = Schema.decodeUnknownEffect(TaskRow);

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
                ...Struct.pick(current, ["id", "title", "taskLayout", "createdAt"]),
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

    const setTaskLayout = Effect.fn("ProjectStore.setTaskLayout")(function* (
      projectId: ProjectId,
      layout: TaskLayout,
    ) {
      yield* requireProject(database, projectId);

      yield* database
        .update(table)
        .set({ taskLayout: layout })
        .where(eq(table.id, projectId))
        .pipe(Effect.orDie);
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

    /** Saves what `change` makes of what `read` answers, and records it, in one write. None writes nothing. */
    const changing = <Item, Change, E>(
      read: Effect.Effect<Item, E>,
      change: (held: Item) => Option.Option<{ readonly to: Item; readonly change: Change }>,
      save: (to: Item) => Effect.Effect<void>,
      entry: (to: Item, change: Change) => Activity,
    ) =>
      write(
        ({ to, change }) => entry(to, change),
        Effect.gen(function* () {
          const held = yield* read;

          const changed = yield* Effect.fromOption(change(held)).pipe(
            Effect.mapError(() => new Raced()),
          );

          yield* save(changed.to);

          return changed;
        }),
      ).pipe(
        Effect.map(({ to }) => to),
        Effect.catchTag("Raced", () => read),
      );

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

      return yield* changing(
        getLink(linkId),
        change,
        Effect.fnUntraced(function* (to) {
          const {
            origins = null,
            changedIn = null,
            removedAt = null,
            ...row
          } = yield* linkToRow(to);

          yield* database
            .update(linkTable)
            .set({ ...row, origins, changedIn, removedAt })
            .where(eq(linkTable.id, linkId));
        }, Effect.orDie),
        (to, change) => linkChanged(to, change, at, by),
      );
    });

    const tasks = Effect.fn("ProjectStore.tasks")(function* (projectId: ProjectId) {
      const rows = yield* database
        .select()
        .from(taskTable)
        .where(eq(taskTable.projectId, projectId))
        .orderBy(asc(taskTable.id));

      return yield* Effect.forEach(rows, (row) => taskFromRow(withoutNulls(row)));
    }, Effect.orDie);

    const addTask = Effect.fn("ProjectStore.addTask")(function* (task: Task, by: Attribution) {
      const row = yield* taskToRow(task).pipe(Effect.orDie);

      yield* write(
        taskChanged(task, "added", task.createdAt, by),
        Effect.gen(function* () {
          yield* requireProject(database, task.projectId);
          yield* database.insert(taskTable).values(row).pipe(Effect.orDie);
        }),
      );
    });

    const getTask = Effect.fnUntraced(function* (taskId: TaskId) {
      const [row] = yield* database
        .select()
        .from(taskTable)
        .where(eq(taskTable.id, taskId))
        .pipe(Effect.orDie);

      if (row === undefined) {
        return yield* new TaskNotFound({ taskId });
      }

      return yield* taskFromRow(withoutNulls(row)).pipe(Effect.orDie);
    });

    const changeTask = Effect.fn("ProjectStore.changeTask")(function* (
      taskId: TaskId,
      change: (held: Task) => Option.Option<{ readonly to: Task; readonly change: TaskChange }>,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;

      return yield* changing(
        getTask(taskId),
        change,
        Effect.fnUntraced(function* (to) {
          const { origins = null, undo = null, removedAt = null, ...row } = yield* taskToRow(to);

          yield* database
            .update(taskTable)
            .set({ ...row, origins, undo, removedAt })
            .where(eq(taskTable.id, taskId));
        }, Effect.orDie),
        (to, change) => taskChanged(to, change, at, by),
      );
    });

    return ProjectStore.Service.of({
      add,
      get,
      setStatus,
      checkStatus,
      setTaskLayout,
      list,
      links,
      addLink,
      changeLink,
      tasks,
      addTask,
      changeTask,
    });
  }),
);

export * as SqliteProjectStore from "./project-store.ts";
