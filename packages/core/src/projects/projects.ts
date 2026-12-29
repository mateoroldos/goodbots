import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { Origins } from "@goodbots/domain/origin";
import type {
  CreateProject,
  ProjectNotFound,
  StatusChanged,
  StatusSaid,
} from "@goodbots/domain/project";
import { Project, ProjectId } from "@goodbots/domain/project";
import { Context, DateTime, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ProjectStore } from "./project-store.ts";

export interface Interface {
  /** Creates it with a first status that says nothing is done yet, recorded as your activity. */
  readonly create: (input: CreateProject) => Effect.Effect<Project>;
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
  /**
   * Sets the one sentence that says where it stands, recorded as `actor`'s activity. `origins` are the outside text
   * that may be behind it, and `written` when and in which turn, or now in none. The words it has already stay as
   * they were written, and are recorded as said again. Answers the project.
   */
  readonly setStatus: (
    projectId: ProjectId,
    status: string,
    origins: Origins | undefined,
    written: Omit<StatusSaid, "by"> | undefined,
    actor: Actor,
  ) => Effect.Effect<Project, ProjectNotFound>;
  /**
   * Keeps your word that its status is correct, so the outside text behind it marks no thread it is given to, or takes
   * that back, recorded as your activity: no tool of an agent gives it. `status` is the one you read: when an agent
   * has set another since, it fails. Answers the project.
   */
  readonly checkStatus: (
    projectId: ProjectId,
    status: string,
    isCorrect: boolean,
  ) => Effect.Effect<Project, ProjectNotFound | StatusChanged>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Projects") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ProjectStore.Service;
    const random = yield* SecureRandom;

    const create = Effect.fn("Projects.create")(function* (input: CreateProject) {
      const project = Project.make({
        ...input,
        id: ProjectId.fromUuid(yield* random.uuidV7()),
        status: "Not started.",
        createdAt: yield* DateTime.now,
      });

      yield* store.add(project, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor: Actor.cases.You.make({}),
      });

      return project;
    });

    const setStatus = Effect.fn("Projects.setStatus")(function* (
      projectId: ProjectId,
      status: string,
      origins: Origins | undefined,
      written: Omit<StatusSaid, "by"> | undefined,
      actor: Actor,
    ) {
      return yield* store.setStatus(projectId, status, origins, written, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor,
      });
    });

    const checkStatus = Effect.fn("Projects.checkStatus")(function* (
      projectId: ProjectId,
      status: string,
      isCorrect: boolean,
    ) {
      return yield* store.checkStatus(projectId, status, isCorrect, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor: Actor.cases.You.make({}),
      });
    });

    return Service.of({ create, list: store.list, setStatus, checkStatus });
  }),
);

export * as Projects from "./projects.ts";
