import type { Option } from "effect";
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

/**
 * A character you can see. Not one that only joins or directs others, nor an accent alone, nor U+2800, a blank that
 * counts as a symbol, nor U+FFFD, what is left of a character that was lost.
 */
export const visible = /[^\p{Default_Ignorable_Code_Point}\p{White_Space}\p{C}\p{M}\u2800\uFFFD]/u;

/** What you write to make an agent. */
export const AgentDraft = Schema.Struct({
  name: Text.check(Schema.isPattern(visible)),
  face: Schema.optionalKey(Face),
  /** Well under what a version can hold, however many bytes its characters take. */
  instructions: Schema.String.check(Schema.isMaxLength(200_000)),
});

export type AgentDraft = typeof AgentDraft.Type;

const toAgentId = Schema.decodeOption(AgentId);

/** The id an agent called `name` gets, `trip-planner` for "Trip planner"; none when the name holds no letter of a to z and no digit. */
export const agentIdOf = (name: string): Option.Option<AgentId> => {
  const words = name
    .normalize("NFKD")
    .replaceAll(/[\p{M}'’]/gu, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);

  // Short enough for any system's file names.
  return toAgentId((words ?? []).join("-").slice(0, 60).replace(/-$/, ""));
};

export class AgentNotFound extends Schema.TaggedError<
  AgentNotFound,
  { readonly brand: unique symbol }
>()("AgentNotFound", { agentId: AgentId }, { httpApiStatus: 404 }) {}

/** A file in the workspace already has this agent's name, so creating it would write over that one. */
export class AgentIdTaken extends Schema.TaggedError<
  AgentIdTaken,
  { readonly brand: unique symbol }
>()("AgentIdTaken", { agentId: AgentId }, { httpApiStatus: 409 }) {}

/** The agent's file isn't the one you opened, so saving over it would lose what it says now. */
export class AgentChanged extends Schema.TaggedError<
  AgentChanged,
  { readonly brand: unique symbol }
>()("AgentChanged", { agentId: AgentId }, { httpApiStatus: 409 }) {}

/** An agent names a model whose provider goodbots doesn't know. */
export class ModelNotFound extends Schema.TaggedError<
  ModelNotFound,
  { readonly brand: unique symbol }
>()("ModelNotFound", { model: Schema.String }) {}
