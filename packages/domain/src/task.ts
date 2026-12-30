import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project-id.ts";
import { Line } from "./text.ts";
import { TurnId } from "./turn.ts";

export const TaskId = PrefixedId("tsk", "TaskId");

export type TaskId = typeof TaskId.Type;

export const TaskTitle = Line.check(Schema.isMaxLength(200));

/** How far a task is, in the order it gets there. */
export const Stage = Schema.Literals(["todo", "doing", "done"]);

export type Stage = typeof Stage.Type;

/** What a change can give a task, and undo give back. */
const Changeable = Schema.Struct({
  title: TaskTitle,
  /** The outside text that may be behind its title. */
  origins: Schema.optionalKey(Origins),
  stage: Stage,
});

/** Something to do in a project, on its Board. Yours or an agent's: whoever does it moves it. */
export const Task = Schema.Struct({
  id: TaskId,
  projectId: ProjectId,
  ...Changeable.fields,
  /** When it got to its stage. */
  movedAt: Schema.DateTimeUtcFromString,
  /**
   * The turn whose agent changed it last, and what it was before that turn: without `to`, the turn added it. Absent
   * once someone else changes it, or the turn itself put it back: nothing of the turn's is left to undo.
   */
  undo: Schema.optionalKey(Schema.Struct({ turnId: TurnId, to: Schema.optionalKey(Changeable) })),
  createdAt: Schema.DateTimeUtcFromString,
  /** It is off the Board, and can be brought back. */
  removedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
});

export type Task = typeof Task.Type;

/** What was done to a task. */
export const TaskChange = Schema.Literals([
  "added",
  "renamed",
  "moved",
  "removed",
  "broughtBack",
  /** Given back what it was before a turn changed it. */
  "undone",
]);

export type TaskChange = typeof TaskChange.Type;

export class TaskNotFound extends Schema.TaggedError<
  TaskNotFound,
  { readonly brand: unique symbol }
>()("TaskNotFound", { taskId: TaskId }, { httpApiStatus: 404 }) {}
