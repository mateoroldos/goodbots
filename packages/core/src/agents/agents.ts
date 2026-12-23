import type {
  Agent,
  AgentDraft,
  AgentId,
  AgentIdTaken,
  AgentNotFound,
} from "@goodbots/domain/agent";
import type { Effect } from "effect";
import { Context } from "effect";

/** An agent with the instructions it follows, read from the workspace. */
export interface Definition {
  readonly agent: Agent;
  readonly instructions: string;
}

/** The agents you defined. Each read sees the workspace as it is now. */
export interface Interface {
  /** Where an agent's file goes, as an absolute path, for telling you. */
  readonly folder: string;
  readonly list: Effect.Effect<ReadonlyArray<Agent>>;
  readonly get: (agentId: AgentId) => Effect.Effect<Definition, AgentNotFound>;
  /** Writes a new agent's file, and never over another. Run it through `Versions.save`, so it becomes a version. */
  readonly create: (agentId: AgentId, draft: AgentDraft) => Effect.Effect<void, AgentIdTaken>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Agents") {}

export * as Agents from "./agents.ts";
