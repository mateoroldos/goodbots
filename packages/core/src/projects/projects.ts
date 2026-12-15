import type { Actor } from "@goodbots/domain/activity";
import { ActivityId } from "@goodbots/domain/activity";
import type { Project, ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import { Context, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ProjectStore } from "./project-store.ts";

export interface Interface {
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

    return Service.of({ list: store.list, setStatus });
  }),
);

export * as Projects from "./projects.ts";
