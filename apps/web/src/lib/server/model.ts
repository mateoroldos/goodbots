import { AnthropicClient, AnthropicLanguageModel } from "@effect/ai-anthropic";
import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import { OpenRouterClient, OpenRouterLanguageModel } from "@effect/ai-openrouter";
import { Models } from "@goodbots/core/models";
import { ModelNotFound } from "@goodbots/domain/agent";
import { Array, Config, Effect, Layer, LayerMap, Match, Option, String } from "effect";
import { LanguageModel } from "effect/ai";
import { FetchHttpClient } from "effect/http";

const key = (name: string) =>
  Config.Redacted(name).pipe(Config.option, Config.map(Option.getOrUndefined));

/** The provider's LanguageModel for `provider/model`, or none when goodbots doesn't know the provider. */
const languageModel = (name: string) => {
  const [provider = "", ...rest] = String.split(name, "/");
  const model = Array.join(rest, "/");

  if (model === "") {
    return Option.none();
  }

  return Match.value(provider).pipe(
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
};

/**
 * The models agents think with: an agent's `model:`, else `GOODBOTS_MODEL` (default `anthropic/claude-opus-5-5`).
 * Either may list several, in a YAML list or comma-separated; each next one answers when the one before fails.
 * Each is written `provider/model`:
 *
 * - `anthropic/<model>`: Anthropic's API, with `ANTHROPIC_API_KEY`.
 * - `openrouter/<model>`, such as `openrouter/moonshotai/kimi-k2`: OpenRouter, with `OPENROUTER_API_KEY`.
 * - `openai/<model>`: any server that speaks OpenAI's chat completions, with `OPENAI_API_KEY`; OpenAI's own API
 *   unless `OPENAI_BASE_URL` names another, such as Ollama's `http://localhost:11434/v1`.
 *
 * Without its key the server still starts; turns then fail until the key is set. An unknown provider in
 * `GOODBOTS_MODEL` stops goodbots; in an agent's file, it fails that agent's turns.
 */
export const layer = Layer.effect(
  Models.Service,
  Effect.gen(function* () {
    const setting = yield* Config.String("GOODBOTS_MODEL").pipe(
      Config.withDefault("anthropic/claude-opus-5-5"),
    );

    const defaults = Array.map(String.split(setting, ","), String.trim);

    if (Array.some(defaults, (name) => Option.isNone(languageModel(name)))) {
      return yield* Effect.die(
        `GOODBOTS_MODEL is "${setting}": write each model as provider/model, with provider anthropic, openrouter or openai.`,
      );
    }

    const models = yield* LayerMap.make((name: string) =>
      Option.match(languageModel(name), {
        onNone: () =>
          Layer.effect(
            LanguageModel.LanguageModel,
            Effect.fail(new ModelNotFound({ model: name })),
          ),
        onSome: (chosen) => Layer.orDie(chosen),
      }),
    );

    return Models.Service.of({
      chain: (names) =>
        Array.map(Array.isReadonlyArrayNonEmpty(names) ? names : defaults, (name) =>
          models.get(name),
        ),
    });
  }),
).pipe(Layer.provide(FetchHttpClient.layer));

export * as Model from "./model.ts";
