import type { Provider } from "@goodbots/domain/provider";

const names: Readonly<Record<Provider, string>> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  chatgpt: "ChatGPT",
};

/** What you call a provider. */
export const providerName = (provider: Provider) => names[provider];
