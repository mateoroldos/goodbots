import type { Agent, AgentId } from "@goodbots/domain/agent";

type Shown = Pick<Agent, "id" | "name"> & { readonly face?: Agent["face"] | undefined };

/** The name and face of the agent with this id, or its id once no file has it. */
export const agentShown = (agents: ReadonlyArray<Shown>, agentId: string): Omit<Shown, "id"> =>
  agents.find(({ id }) => id === agentId) ?? { name: `${agentId} (unavailable)` };

export const agentName = (agents: ReadonlyArray<Shown>, agentId: AgentId) =>
  agentShown(agents, agentId).name;

const letters = new Intl.Segmenter();

/** A name's first letter, or its emoji, past the quote an outside agent's opens with. */
export const initialOf = (name: string) => {
  const [first] = letters.segment(name.replace(/^"/, ""));

  return first?.segment.toUpperCase();
};
