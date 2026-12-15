import { AnthropicClient, AnthropicLanguageModel } from "@effect/ai-anthropic";
import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import { OpenRouterClient, OpenRouterLanguageModel } from "@effect/ai-openrouter";
import { Array, Config, Effect, Layer, Match, Option, String } from "effect";
import { FetchHttpClient } from "effect/http";

const key = (name: string) =>
  Config.Redacted(name).pipe(Config.option, Config.map(Option.getOrUndefined));

/**
 * The LanguageModel every agent uses, from `GOODBOTS_MODEL` as `provider/model` (default `anthropic/claude-opus-5-5`):
 *
 * - `anthropic/<model>`: Anthropic's API, with `ANTHROPIC_API_KEY`.
 * - `openrouter/<model>`, such as `openrouter/moonshotai/kimi-k2`: OpenRouter, with `OPENROUTER_API_KEY`.
 * - `openai/<model>`: any server that speaks OpenAI's chat completions, with `OPENAI_API_KEY`; OpenAI's own API
 *   unless `OPENAI_BASE_URL` names another, such as Ollama's `http://localhost:11434/v1`.
 *
 * Without its key the server still starts; turns then fail until the key is set. An unknown provider stops goodbots.
 */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const setting = yield* Config.String("GOODBOTS_MODEL").pipe(
      Config.withDefault("anthropic/claude-opus-5-5"),
    );

    const [provider = "", ...rest] = String.split(setting, "/");
    const model = Array.join(rest, "/");

    const chosen = Match.value(provider).pipe(
      Match.when("anthropic", () =>
        AnthropicLanguageModel.layer({ model }).pipe(
          Layer.provide(AnthropicClient.layerConfig({ apiKey: key("ANTHROPIC_API_KEY") })),
        ),
      ),
      Match.when("openrouter", () =>
        OpenRouterLanguageModel.layer({ model }).pipe(
          Layer.provide(OpenRouterClient.layerConfig({ apiKey: key("OPENROUTER_API_KEY") })),
        ),
      ),
      Match.when("openai", () =>
        OpenAiLanguageModel.layer({ model }).pipe(
          Layer.provide(
            OpenAiClient.layerConfig({
              apiKey: key("OPENAI_API_KEY"),
              apiUrl: Config.String("OPENAI_BASE_URL").pipe(
                Config.withDefault("https://api.openai.com/v1"),
              ),
            }),
          ),
        ),
      ),
      Match.option,
    );

    if (Option.isNone(chosen) || model === "") {
      return yield* Effect.die(
        `GOODBOTS_MODEL is "${setting}": write it as provider/model, with provider anthropic, openrouter or openai.`,
      );
    }

    return chosen.value.pipe(Layer.provide(FetchHttpClient.layer));
  }),
);

export * as Model from "./model.ts";
