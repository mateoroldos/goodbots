import { error, invalid } from "@sveltejs/kit";
import { command, form, query } from "$app/server";
import { Tasks } from "@goodbots/core/tasks";
import { Actor } from "@goodbots/domain/activity";
import { ProjectId } from "@goodbots/domain/project";
import type { Task } from "@goodbots/domain/task";
import { Stage, TaskId, TaskTitle } from "@goodbots/domain/task";
import { TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Effect, Option, Schema } from "effect";
import { boardOutside } from "#lib/outside/outside-view.ts";
import type { OutsideView } from "#lib/outside/outside-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** A task on a project's Board, as a page shows it. */
export interface TaskView {
  readonly id: TaskId;
  readonly title: string;
  readonly stage: Stage;
  /** When it got to its stage. */
  readonly movedAt: string;
  /** The outside text that may be behind its title. */
  readonly outside: OutsideView | undefined;
  /** It is off the Board, and can be brought back. */
  readonly isRemoved: boolean;
  /** The turn whose agent changed it last, unless someone else did since, and what it was before: nothing when the turn added it. */
  readonly undo:
    | {
        readonly turnId: string;
        readonly to: { readonly title: string; readonly stage: Stage } | undefined;
      }
    | undefined;
}

/** What you change of a task with one press. */
export type TaskChange = Pick<TaskView, "stage"> | Pick<TaskView, "isRemoved">;

const you = Actor.cases.You.make({});

const viewOf = ({ id, title, stage, movedAt, origins, removedAt, undo }: Task): TaskView => ({
  id,
  title: readable(title),
  stage,
  movedAt: DateTime.formatIso(movedAt),
  outside: origins && boardOutside(origins),
  isRemoved: removedAt !== undefined,
  undo: undo && {
    turnId: undo.turnId,
    to: undo.to && { title: readable(undo.to.title), stage: undo.to.stage },
  },
});

/** A project's tasks, those removed too, oldest first. */
export const listTasks = query(Schema.toStandardSchemaV1(ProjectId), (projectId) =>
  CoreRuntime.run(
    Tasks.Service.use((tasks) => tasks.list(projectId)).pipe(Effect.map(Array.map(viewOf))),
  ),
);

/** What you typed as a task's title, when it can be one. */
const titleOf = (typed: string) =>
  Option.getOrUndefined(Schema.decodeOption(TaskTitle)(typed.trim()));

const badTitle = "Write what there is to do, in at most 200 characters.";

/** Adds a task of yours to a project's Board, and answers its id. */
export const addTask = form(
  Schema.toStandardSchemaV1(Schema.Struct({ projectId: ProjectId, title: Schema.String })),
  ({ projectId, title: typed }, issue) => {
    const title = titleOf(typed);

    if (title === undefined) {
      invalid(issue.title(badTitle));
    }

    return CoreRuntime.run(
      Tasks.Service.use((tasks) => tasks.add({ projectId, title }, you)),
      () => error(404, "This project doesn't exist."),
    ).then(async ({ id }) => {
      await listTasks(projectId).refresh();

      return id;
    });
  },
);

const refreshed = ({ projectId }: Task) => listTasks(projectId).refresh();

const gone = () => error(404, "This task doesn't exist.");

/** Gives a task another title: your words, with no outside text behind them. */
export const renameTask = form(
  Schema.toStandardSchemaV1(Schema.Struct({ taskId: TaskId, title: Schema.String })),
  ({ taskId, title: typed }, issue) => {
    const title = titleOf(typed);

    if (title === undefined) {
      invalid(issue.title(badTitle));
    }

    return CoreRuntime.run(
      Tasks.Service.use((tasks) => tasks.rename(taskId, { title }, you)),
      gone,
    ).then(refreshed);
  },
);

/** Moves a task to another stage, as you. */
export const moveTask = command(
  Schema.toStandardSchemaV1(Schema.Struct({ taskId: TaskId, stage: Stage })),
  ({ taskId, stage }) =>
    CoreRuntime.run(
      Tasks.Service.use((tasks) => tasks.move(taskId, stage, you)),
      gone,
    ).then(refreshed),
);

/** Takes a task off its Board, as you. */
export const removeTask = command(Schema.toStandardSchemaV1(TaskId), (taskId) =>
  CoreRuntime.run(
    Tasks.Service.use((tasks) => tasks.remove(taskId, you)),
    gone,
  ).then(refreshed),
);

/** Puts a removed task back on its Board, as you. */
export const bringBackTask = command(Schema.toStandardSchemaV1(TaskId), (taskId) =>
  CoreRuntime.run(
    Tasks.Service.use((tasks) => tasks.bringBack(taskId, you)),
    gone,
  ).then(refreshed),
);

/** Takes back what a turn did to a task, as you. Answers the task, and whether it did: not once someone else changed it since. */
export const undoTask = command(
  Schema.toStandardSchemaV1(Schema.Struct({ taskId: TaskId, turnId: TurnId })),
  ({ taskId, turnId }) =>
    CoreRuntime.run(
      Tasks.Service.use((tasks) => tasks.undo(taskId, turnId, you)),
      gone,
    ).then(async ({ task, isUndone }) => {
      await refreshed(task);

      return { task: viewOf(task), isUndone };
    }),
);
