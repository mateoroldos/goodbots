import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { CreateProject, ProjectNotFound } from "@goodbots/domain/project";
import { Project, ProjectId } from "@goodbots/domain/project";
import { Context, DateTime, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ProjectStore } from "./project-store.ts";

export interface Interface {
  /** Creates it with a first status that says nothing is done yet, recorded as your activity. */
  readonly create: (input: CreateProject) => Effect.Effect<Project>;
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
  /** Sets the one sentence that says where it stands, recorded as `actor`'s activity. Answers the project. */
  readonly setStatus: (
    projectId: ProjectId,
    status: string,
    actor: Actor,
  ) => Effect.Effect<Project, ProjectNotFound>;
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
      actor: Actor,
    ) {
      return yield* store.setStatus(projectId, status, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor,
      });
    });

    return Service.of({ create, list: store.list, setStatus });
  }),
);

export * as Projects from "./projects.ts";
