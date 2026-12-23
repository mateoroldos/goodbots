import { Schema } from "effect";
import { Face } from "./face.ts";
import { Rules } from "./rule.ts";
import { Text } from "./text.ts";

/**
 * The name of the agent's file without `.md`: lowercase letters and digits, in words joined by single dashes, such as
 * `randal` for `agents/randal.md`. Renaming the file renames the agent.
 */
export const AgentId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  Schema.brand("AgentId"),
);

export type AgentId = typeof AgentId.Type;

/** Its instructions live in the workspace repository, not here. */
export const Agent = Schema.Struct({
  id: AgentId,
  name: Text,
  /** What it looks like. Without one it shows its name's first letter. */
  face: Schema.optionalKey(Face),
  /**
   * The model it thinks with, as `provider/model`, or a list: each next one answers when the one before fails.
   * goodbots' default when absent.
   */
  model: Schema.optionalKey(Schema.Union([Text, Schema.NonEmptyArray(Text)])),
  /** The most model steps a turn takes; the last one answers without tools. No limit when absent. */
  steps: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  /** Its rule per tool, by the tool's name; its `default` covers those without one, then `goodbots.yaml`'s rules, else a tool runs. */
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
