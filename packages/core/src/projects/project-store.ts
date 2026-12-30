import type { ActivityId, Attribution } from "@goodbots/domain/activity";
import type { Link, LinkChange, LinkId, LinkNotFound } from "@goodbots/domain/link";
import type { Origins } from "@goodbots/domain/origin";
import type {
  Project,
  ProjectId,
  ProjectNotFound,
  StatusChanged,
  StatusWriting,
  TaskLayout,
} from "@goodbots/domain/project";
import type { Task, TaskChange, TaskId, TaskNotFound } from "@goodbots/domain/task";
import type { Effect, Option } from "effect";
import { Context } from "effect";

/** Where projects are kept, with the links and tasks on their Boards. Inserts never overwrite; a duplicate id is a defect. */
export interface Interface {
  /** Records who created it in the activity log, in the same write. */
  readonly add: (project: Project, by: Attribution) => Effect.Effect<void>;
  /**
   * Sets its status with the `origins` of its text and who wrote it, and records it in the activity log, in the same
   * write. Answers the project. The words it has already keep who wrote them first, their origins, and your word on
   * them: they are recorded as set again.
   */
  readonly setStatus: (
    projectId: ProjectId,
    status: string,
    origins: Origins | undefined,
    writing: StatusWriting,
    activityId: ActivityId,
  ) => Effect.Effect<Project, ProjectNotFound>;
  /**
   * Marks its status correct, by your word, or takes that back, and records it in the activity log, in the same write.
   * It counts for `status` alone: another one fails. Setting a status drops the mark. Answers the project. One that
   * stands so already answers as it is, with nothing recorded.
   */
  readonly checkStatus: (
    projectId: ProjectId,
    status: string,
    isCorrect: boolean,
    by: Attribution,
  ) => Effect.Effect<Project, ProjectNotFound | StatusChanged>;
  /** Keeps how its tasks stand on its Board. It is how you look at them, not a change to them, so no activity says it. */
  readonly setTaskLayout: (
    projectId: ProjectId,
    layout: TaskLayout,
  ) => Effect.Effect<void, ProjectNotFound>;
  readonly get: (projectId: ProjectId) => Effect.Effect<Project, ProjectNotFound>;
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
  /** A project's links, those removed too, oldest first. */
  readonly links: (projectId: ProjectId) => Effect.Effect<ReadonlyArray<Link>>;
  /** Records who added it in the activity log, in the same write. */
  readonly addLink: (link: Link, by: Attribution) => Effect.Effect<void, ProjectNotFound>;
  /**
   * Keeps what `change` makes of the link as it stands, and records it in the activity log, in the same write. Answers
   * the link. None changes nothing, and records nothing.
   */
  readonly changeLink: (
    linkId: LinkId,
    change: (held: Link) => Option.Option<{ readonly to: Link; readonly change: LinkChange }>,
    by: Attribution,
  ) => Effect.Effect<Link, LinkNotFound>;
  /** A project's tasks, those removed too, oldest first. */
  readonly tasks: (projectId: ProjectId) => Effect.Effect<ReadonlyArray<Task>>;
  /** Records who added it in the activity log, in the same write. */
  readonly addTask: (task: Task, by: Attribution) => Effect.Effect<void, ProjectNotFound>;
  /** As `changeLink`, for a task. */
  readonly changeTask: (
    taskId: TaskId,
    change: (held: Task) => Option.Option<{ readonly to: Task; readonly change: TaskChange }>,
    by: Attribution,
  ) => Effect.Effect<Task, TaskNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ProjectStore") {}

export * as ProjectStore from "./project-store.ts";
