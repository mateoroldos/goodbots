import { Schema } from "effect";
import { defaultModel } from "./settings.ts";

/** Who answers for a model to whoever has a key. */
export const KeyedProvider = Schema.Literals(["anthropic", "openai", "openrouter"]);

export type KeyedProvider = typeof KeyedProvider.Type;

/** Who answers for a model: the first part of its name. */
export const Provider = Schema.Literals([...KeyedProvider.literals, "chatgpt"]);

export type Provider = typeof Provider.Type;

/** The model goodbots takes from each provider when you name none. */
export const usualModels: Readonly<Record<Provider, string>> = {
  anthropic: defaultModel,
  // The newest of OpenAI's that calls tools over chat completions, which is what `openai/` speaks.
  openai: "openai/gpt-5.4",
  openrouter: "openrouter/anthropic/claude-opus-5.5",
  chatgpt: "chatgpt/gpt-6-luna",
};

/** A provider's key as you paste it: what a header can carry, without the spaces around it. */
export const ProviderKey = Schema.Trim.check(Schema.isPattern(/^[!-~]{8,500}$/));

/** Whose key it is, as each provider starts its own; none when none of them does. */
export const ownerOf = (key: string): KeyedProvider | undefined => {
  if (key.startsWith("sk-ant-")) {
    return "anthropic";
  }

  if (key.startsWith("sk-or-")) {
    return "openrouter";
  }

  return key.startsWith("sk-") ? "openai" : undefined;
};

/** Where a provider's key is. */
export const KeyStanding = Schema.TaggedUnion({
  Missing: {},
  /** Saved by you as a file. `ending` is its last characters, to tell it from another. */
  Saved: { ending: Schema.String },
  /** Set as the variable `name` where goodbots starts, which wins over a saved one. */
  InEnvironment: { name: Schema.String },
});

export type KeyStanding = typeof KeyStanding.Type;

/** goodbots starts with the variable `name`, which wins over any key it would save. */
export class KeyInEnvironment extends Schema.TaggedError<
  KeyInEnvironment,
  { readonly brand: unique symbol }
>()("KeyInEnvironment", { name: Schema.String }, { httpApiStatus: 409 }) {}
