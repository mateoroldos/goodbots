import type { Agent, AgentId } from "@goodbots/domain/agent";

/** The name of the agent with this id, or its id once no file has it. */
export const agentName = (agents: ReadonlyArray<Pick<Agent, "id" | "name">>, agentId: AgentId) =>
  agents.find(({ id }) => id === agentId)?.name ?? `${agentId} (renamed or removed)`;

const letters = new Intl.Segmenter();

/** A name's first letter, or its emoji. */
export const initialOf = (name: string) => {
  const [first] = letters.segment(name);

  return first?.segment.toUpperCase();
};
