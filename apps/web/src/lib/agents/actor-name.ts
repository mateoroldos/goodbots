import { Actor } from "@goodbots/domain/activity";
import type { Agent } from "@goodbots/domain/agent";
import { agentName } from "#lib/agents/agent-name.ts";
import { quotedName } from "#lib/text/agent-text.ts";

/** Who did something, by name: one an outside agent gave itself stands in quotes. */
export const actorName = (agents: ReadonlyArray<Pick<Agent, "id" | "name">>, actor: Actor) =>
  Actor.match(actor, {
    You: () => "You",
    Agent: ({ agentId }) => agentName(agents, agentId),
    Schedule: () => "A schedule",
    Outside: ({ client }) => quotedName(client),
  });
