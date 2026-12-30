import type { TaskView } from "#lib/tasks/tasks.remote.ts";
import { Stage } from "@goodbots/domain/task";

/** In the order a task gets there. */
export const stages = Stage.literals;

/** The stages of a task, as you read them. */
export const stageWords: Record<Stage, string> = { todo: "To do", doing: "Doing", done: "Done" };

/** What pressing Undo came to. */
export const undoneWords = ({ task, isUndone }: { task: TaskView; isUndone: boolean }) => {
  if (isUndone) {
    return "Undone";
  }

  return `Changed since, now ${task.isRemoved ? "removed" : stageWords[task.stage]}`;
};

/** What a turn did to a task, all in all. */
export const changedWords = ({ stage, isRemoved, undo }: TaskView) => {
  if (isRemoved) {
    return "Task removed";
  }

  if (undo?.to === undefined) {
    return "Task added";
  }

  return undo.to.stage === stage ? "Task renamed" : `Moved to ${stageWords[stage]}`;
};
