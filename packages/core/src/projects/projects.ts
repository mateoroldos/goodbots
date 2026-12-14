import type { Project } from "@goodbots/domain/project";
import { Context, Effect, Layer } from "effect";
import { ProjectStore } from "./project-store.ts";

export interface Interface {
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Projects") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ProjectStore.Service;

    return Service.of({ list: store.list });
  }),
);

export * as Projects from "./projects.ts";
