import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Text } from "./text.ts";

export const AgentId = PrefixedId("agt", "AgentId");

export type AgentId = typeof AgentId.Type;

/** Its instructions live in the workspace repository, not here. */
export const Agent = Schema.Struct({
  id: AgentId,
  name: Text,
  /** The model it thinks with, as `provider/model`; goodbots' default when absent. */
  model: Schema.optionalKey(Text),
});

export type Agent = typeof Agent.Type;

export class AgentNotFound extends Schema.TaggedError<
  AgentNotFound,
  { readonly brand: unique symbol }
>()("AgentNotFound", { agentId: AgentId }, { httpApiStatus: 404 }) {}

/** An agent names a model whose provider goodbots doesn't know. */
export class ModelNotFound extends Schema.TaggedError<
  ModelNotFound,
  { readonly brand: unique symbol }
>()("ModelNotFound", { model: Schema.String }) {}
