import type { KeyedProvider, Provider } from "@goodbots/domain/provider";
import { Provider as ProviderSchema } from "@goodbots/domain/provider";
import { Schema } from "effect";

const names: Readonly<Record<Provider, string>> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  chatgpt: "ChatGPT",
};

/** What you call a provider. */
export const providerName = (provider: Provider) => names[provider];

const isProvider = Schema.is(ProviderSchema);

/** Who answers as `model`: its provider, or the model itself where any server can answer or goodbots knows none. */
export const answering = (model: string) => {
  const provider = model.split("/")[0];

  return isProvider(provider) && provider !== "openai" ? names[provider] : model;
};

/** Who wrote out a recording, by the model's name, or the host of a server of your own. */
export const writtenBy = (by: string) => {
  const provider = by.split("/")[0];

  return isProvider(provider) ? names[provider] : by;
};

/** Where you make a key of each provider. */
export const keyPages: ReadonlyArray<{ readonly provider: KeyedProvider; readonly url: string }> = [
  { provider: "anthropic", url: "https://platform.claude.com/keys/api-keys" },
  { provider: "openai", url: "https://platform.openai.com/api-keys" },
  { provider: "openrouter", url: "https://openrouter.ai/keys" },
];
