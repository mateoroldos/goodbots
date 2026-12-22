import type { Agent, AgentId } from "@goodbots/domain/agent";

/** The name of the agent with this id, or its id once no file has it. */
export const agentName = (agents: ReadonlyArray<Pick<Agent, "id" | "name">>, agentId: AgentId) =>
  agents.find(({ id }) => id === agentId)?.name ?? `${agentId} (renamed or removed)`;
