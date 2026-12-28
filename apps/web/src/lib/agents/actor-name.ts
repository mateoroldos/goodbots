import { Actor } from "@goodbots/domain/activity";
import type { Agent } from "@goodbots/domain/agent";
import { agentName } from "#lib/agents/agent-name.ts";

/** Who did something, by name. */
export const actorName = (agents: ReadonlyArray<Pick<Agent, "id" | "name">>, actor: Actor) =>
  Actor.match(actor, {
    You: () => "You",
    Agent: ({ agentId }) => agentName(agents, agentId),
    Schedule: () => "A schedule",
    Outside: ({ client }) => client,
  });
