import { AnthropicClient, AnthropicLanguageModel } from "@effect/ai-anthropic";
import { Config, Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "effect/http";

/**
 * The LanguageModel every agent uses: Anthropic, `GOODBOTS_MODEL` (default `claude-opus-5-5`).
 * Without `ANTHROPIC_API_KEY` the server still starts; turns then answer 503 until the key is set.
 */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const model = yield* Config.String("GOODBOTS_MODEL").pipe(
      Config.withDefault("claude-opus-5-5"),
    );

    return AnthropicLanguageModel.layer({ model }).pipe(
      Layer.provide(
        AnthropicClient.layerConfig({
          apiKey: Config.Redacted("ANTHROPIC_API_KEY").pipe(
            Config.option,
            Config.map(Option.getOrUndefined),
          ),
        }),
      ),
      Layer.provide(FetchHttpClient.layer),
    );
  }),
);

export * as Model from "./model.ts";
