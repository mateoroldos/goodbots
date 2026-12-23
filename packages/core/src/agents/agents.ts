import type {
  Agent,
  AgentChanged,
  AgentDraft,
  AgentId,
  AgentIdTaken,
  AgentNotFound,
} from "@goodbots/domain/agent";
import type { RuleChange } from "@goodbots/domain/rule";
import type { SaveRefused } from "@goodbots/domain/version";
import type { Effect } from "effect";
import { Context } from "effect";

/** An agent with the instructions it follows, read from the workspace. */
export interface Definition {
  readonly agent: Agent;
  readonly instructions: string;
}

/** An agent as its file read when you opened it to edit. */
export interface Opened extends Definition {
  /** Names what the file held, so an edit can tell whether it still does. */
  readonly digest: string;
}

/** The agents you defined. Each read sees the workspace as it is now. */
export interface Interface {
  readonly list: Effect.Effect<ReadonlyArray<Agent>>;
  readonly get: (agentId: AgentId) => Effect.Effect<Definition, AgentNotFound>;
  /** Writes a new agent's file, and never over another. Run it through `Versions.save`, so it becomes a version. */
  readonly create: (agentId: AgentId, draft: AgentDraft) => Effect.Effect<void, AgentIdTaken>;
  readonly open: (agentId: AgentId) => Effect.Effect<Opened, AgentNotFound>;
  /**
   * Writes `draft` into the agent's file, while it still holds what `digest` names, and keeps the rest of the file.
   * Refused when the file can't be written that way. Run it through `Versions.save`, so it becomes a version.
   */
  readonly edit: (
    agentId: AgentId,
    draft: AgentDraft,
    digest: string,
  ) => Effect.Effect<void, AgentNotFound | AgentChanged | SaveRefused>;
  /** Writes one tool's rule into the agent's file, or takes its line out, under the conditions of `edit`. */
  readonly setRule: (
    agentId: AgentId,
    change: Pick<RuleChange, "tool" | "to">,
    digest: string,
  ) => Effect.Effect<void, AgentNotFound | AgentChanged | SaveRefused>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Agents") {}

export * as Agents from "./agents.ts";
