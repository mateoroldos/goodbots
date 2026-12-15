import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Rules } from "./rule.ts";
import { Text } from "./text.ts";

export const AgentId = PrefixedId("agt", "AgentId");

export type AgentId = typeof AgentId.Type;

/** Its instructions live in the workspace repository, not here. */
export const Agent = Schema.Struct({
  id: AgentId,
  name: Text,
  /**
   * The model it thinks with, as `provider/model`, or a list: each next one answers when the one before fails.
   * goodbots' default when absent.
   */
  model: Schema.optionalKey(Schema.Union([Text, Schema.NonEmptyArray(Text)])),
  /** The most model steps a turn takes; the last one answers without tools. No limit when absent. */
  steps: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  /** Its rule per tool, by the tool's name; a tool without one follows `ruleFor`'s default. */
  rules: Schema.optionalKey(Rules),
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
