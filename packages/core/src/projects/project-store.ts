import type { Attribution } from "@goodbots/domain/activity";
import type { Project, ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import type { Effect } from "effect";
import { Context } from "effect";

/** Where projects are kept. Inserts never overwrite; a duplicate id is a defect. */
export interface Interface {
  /** Records who created it in the activity log, in the same write. */
  readonly add: (project: Project, by: Attribution) => Effect.Effect<void>;
  /** Sets its status, and records who set it in the activity log, in the same write. Answers the project. */
  readonly setStatus: (
    projectId: ProjectId,
    status: string,
    by: Attribution,
  ) => Effect.Effect<Project, ProjectNotFound>;
  readonly get: (projectId: ProjectId) => Effect.Effect<Project, ProjectNotFound>;
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ProjectStore") {}

export * as ProjectStore from "./project-store.ts";
