import type { Attribution } from "@goodbots/domain/activity";
import type { Project } from "@goodbots/domain/project";
import type { Effect } from "effect";
import { Context } from "effect";

/** Where projects are kept. Inserts never overwrite; a duplicate id is a defect. */
export interface Interface {
  /** Records who created it in the activity log, in the same write. */
  readonly add: (project: Project, by: Attribution) => Effect.Effect<void>;
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ProjectStore") {}

export * as ProjectStore from "./project-store.ts";
