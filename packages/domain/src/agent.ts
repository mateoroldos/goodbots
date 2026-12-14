import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Text } from "./text.ts";

export const AgentId = PrefixedId("agt", "AgentId");

export type AgentId = typeof AgentId.Type;

/** Its instructions live in the workspace repository, not here. */
export const Agent = Schema.Struct({
  id: AgentId,
  name: Text,
});

export type Agent = typeof Agent.Type;

export class AgentNotFound extends Schema.TaggedError<
  AgentNotFound,
  { readonly brand: unique symbol }
>()("AgentNotFound", { agentId: AgentId }, { httpApiStatus: 404 }) {}
