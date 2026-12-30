import type { Stage } from "@goodbots/domain/task";

/** The stages of a task, as you read them. */
export const stageWords: Record<Stage, string> = { todo: "To do", doing: "Doing", done: "Done" };
