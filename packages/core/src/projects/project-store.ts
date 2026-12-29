import type { Attribution } from "@goodbots/domain/activity";
import type { Origins } from "@goodbots/domain/origin";
import type {
  Project,
  ProjectId,
  ProjectNotFound,
  StatusChanged,
  StatusSaid,
} from "@goodbots/domain/project";
import type { Effect } from "effect";
import { Context } from "effect";

/** Where projects are kept. Inserts never overwrite; a duplicate id is a defect. */
export interface Interface {
  /** Records who created it in the activity log, in the same write. */
  readonly add: (project: Project, by: Attribution) => Effect.Effect<void>;
  /**
   * Sets its status with the `origins` of its text, who set it, and when and in which turn it was `written`, or now, and
   * records it in the activity log, in the same write. Answers the project. The words it has already keep who wrote
   * them and when, their origins, and your word on them: they are recorded as said again, by whoever wrote them last.
   */
  readonly setStatus: (
    projectId: ProjectId,
    status: string,
    origins: Origins | undefined,
    written: Omit<StatusSaid, "by"> | undefined,
    by: Attribution,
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
  readonly get: (projectId: ProjectId) => Effect.Effect<Project, ProjectNotFound>;
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ProjectStore") {}

export * as ProjectStore from "./project-store.ts";
