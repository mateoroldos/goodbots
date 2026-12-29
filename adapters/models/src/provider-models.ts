import { AnthropicClient, AnthropicLanguageModel } from "@effect/ai-anthropic";
import type { FileReader } from "@goodbots/core/file-reader";
import {
  OpenAiTranscriptionModel,
  OpenAiClient as OpenAiResponsesClient,
  OpenAiLanguageModel as OpenAiResponsesModel,
} from "@effect/ai-openai";
import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import {
  OpenRouterClient,
  OpenRouterLanguageModel,
  OpenRouterTranscriptionModel,
} from "@effect/ai-openrouter";
import { Models } from "@goodbots/core/models";
import { ModelNotFound } from "@goodbots/domain/agent";
import {
  Array,
  Cache,
  Config,
  ConfigProvider,
  Duration,
  Effect,
  Exit,
  Layer,
  Match,
  Option,
  Record,
  Redacted,
  Schema,
  String,
} from "effect";
import { LanguageModel, TranscriptionModel } from "effect/ai";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ChatGpt } from "./chatgpt.ts";
import { ProviderError } from "./provider-error.ts";
import { SavedKeys } from "./saved-keys.ts";

const key = (name: string) =>
  Config.Redacted(name).pipe(Config.option, Config.map(Option.getOrUndefined));

const isSet = (name: string) =>
  Effect.map(key(name), (value) => value !== undefined && Redacted.value(value) !== "");

/** Whether `address` is on this machine. */
const local = (address: string) =>
  URL.canParse(address) && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(address).hostname);

/** The stand-in at `apiUrl`, asked as `name`: it speaks OpenAI's chat completions, and takes no key. */
const standIn = (name: string, apiUrl: string) =>
  OpenAiLanguageModel.layer({ model: name }).pipe(Layer.provide(OpenAiClient.layer({ apiUrl })));

/** The provider's LanguageModel for `provider/model`, or none when goodbots doesn't know the provider. */
const languageModel = (name: string, chatGpt: Effect.Success<typeof ChatGpt.make>) => {
  const [provider = "", ...rest] = String.split(name, "/");
  const model = Array.join(rest, "/");

  if (model === "") {
    return Option.none();
  }

  return Match.value(provider).pipe(
    Match.when("anthropic", () =>
      // Anthropic caches a prompt only when asked: this marks the last block, so each step reads the ones before it.
      AnthropicLanguageModel.layer({
        model,
        config: { cache_control: { type: "ephemeral" } },
      }).pipe(Layer.provide(AnthropicClient.layerConfig({ apiKey: key("ANTHROPIC_API_KEY") }))),
    ),
    Match.when("openrouter", () =>
      OpenRouterLanguageModel.layer({ model }).pipe(
        Layer.updateService(OpenRouterClient.OpenRouterClient, ProviderError.wholeClient),
        Layer.provide(OpenRouterClient.layerConfig({ apiKey: key("OPENROUTER_API_KEY") })),
      ),
    ),
    Match.when("openai", () =>
      OpenAiLanguageModel.layer({ model }).pipe(
        Layer.updateService(OpenAiClient.OpenAiClient, ProviderError.failingClient),
        Layer.provide(
          OpenAiClient.layerConfig({
            apiKey: key("OPENAI_API_KEY"),
            apiUrl: openAiUrl,
          }),
        ),
      ),
    ),
    Match.when("chatgpt", () =>
      OpenAiResponsesModel.layer({ model, config: { store: false } }).pipe(
        Layer.provide(
          OpenAiResponsesClient.layer({
            apiUrl: ChatGpt.apiUrl,
            transformClient: HttpClient.mapRequestEffect(chatGpt.authorize),
          }),
        ),
      ),
    ),
    Match.option,
  );
};

const openAiUrl = Config.String("OPENAI_BASE_URL").pipe(
  Config.withDefault("https://api.openai.com/v1"),
);

/** The provider's model for `provider/model` that writes out recordings, or none when goodbots has none there. */
const transcriptionModel = (name: string) => {
  const [provider = "", ...rest] = String.split(name, "/");
  const model = Array.join(rest, "/");

  return Match.value(provider).pipe(
    Match.when("openai", () =>
      OpenAiTranscriptionModel.layer({ model }).pipe(
        Layer.provide(
          OpenAiResponsesClient.layerConfig({ apiKey: key("OPENAI_API_KEY"), apiUrl: openAiUrl }),
        ),
      ),
    ),
    Match.when("openrouter", () =>
      OpenRouterTranscriptionModel.layer({ model }).pipe(
        Layer.provide(OpenRouterClient.layerConfig({ apiKey: key("OPENROUTER_API_KEY") })),
      ),
    ),
    Match.option,
  );
};

const mediaTypes: Readonly<Record<FileReader.Recording["format"], string>> = {
  flac: "audio/flac",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  webm: "audio/webm",
};

/** What a provider says of a model: how many tokens it holds, and whether it takes pictures. */
interface About {
  readonly window: Option.Option<number>;
  readonly sees: Option.Option<boolean>;
}

/** What Anthropic says of a model, only as far as goodbots reads it, so a field it adds never fails the read. */
const AnthropicModel = Schema.Struct({
  max_input_tokens: Schema.optional(Schema.NullOr(Schema.Int)),
  capabilities: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        image_input: Schema.optional(Schema.NullOr(Schema.Struct({ supported: Schema.Boolean }))),
      }),
    ),
  ),
});

/** What OpenRouter says of a model, only as far as goodbots reads it. */
const OpenRouterModel = Schema.Struct({
  data: Schema.Struct({
    context_length: Schema.NullOr(Schema.Int),
    architecture: Schema.optional(
      Schema.NullOr(
        Schema.Struct({
          input_modalities: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
        }),
      ),
    ),
  }),
});

/**
 * What the provider says of `provider/model`: Anthropic and OpenRouter do. None when it knows no such model. Fails while it can't be asked: it has no key, refuses the one it has, can't be reached, or
 * is one of the rest.
 */
const aboutOf = (name: string) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const [provider = "", ...rest] = String.split(name, "/");
    const model = Array.join(rest, "/");
    const [author = "", ...slug] = rest;

    const anthropic = yield* key("ANTHROPIC_API_KEY");
    const openRouter = yield* key("OPENROUTER_API_KEY");

    const ask = Match.value(provider).pipe(
      Match.when("anthropic", () =>
        Option.map(Option.fromUndefinedOr(anthropic), (apiKey) => ({
          request: HttpClientRequest.get(
            `https://api.anthropic.com/v1/models/${encodeURIComponent(model)}`,
          ).pipe(
            HttpClientRequest.setHeaders({
              "x-api-key": Redacted.value(apiKey),
              "anthropic-version": "2023-06-01",
            }),
          ),
          read: (response: HttpClientResponse.HttpClientResponse) =>
            Effect.map(
              HttpClientResponse.schemaBodyJson(AnthropicModel)(response),
              ({ max_input_tokens, capabilities }): About => ({
                window: Option.fromNullishOr(max_input_tokens),
                sees: Option.fromNullishOr(capabilities?.image_input?.supported),
              }),
            ),
        })),
      ),
      Match.when("openrouter", () =>
        Option.map(
          Option.filter(Option.fromUndefinedOr(openRouter), () => slug.length > 0),
          (apiKey) => ({
            request: HttpClientRequest.get(
              `https://openrouter.ai/api/v1/model/${author}/${Array.join(slug, "/")}`,
            ).pipe(HttpClientRequest.bearerToken(Redacted.value(apiKey))),
            read: (response: HttpClientResponse.HttpClientResponse) =>
              Effect.map(
                HttpClientResponse.schemaBodyJson(OpenRouterModel)(response),
                ({ data: { context_length, architecture } }): About => ({
                  window: Option.fromNullishOr(context_length),
                  sees: Option.map(
                    Option.fromNullishOr(architecture?.input_modalities),
                    Array.contains("image"),
                  ),
                }),
              ),
          }),
        ),
      ),
      Match.orElse(() => Option.none()),
    );

    const { request, read } = yield* Effect.fromOption(ask);
    const response = yield* client.execute(request).pipe(Effect.timeout("3 seconds"));

    // A refusal such as an unknown model holds until goodbots restarts; a refused key can be replaced before.
    if (response.status >= 400 && response.status < 500 && ![401, 403].includes(response.status)) {
      return { window: Option.none(), sees: Option.none() };
    }

    return yield* HttpClientResponse.filterStatusOk(response).pipe(Effect.flatMap(read));
  });

/**
 * The models agents think with, each written `provider/model`:
 *
 * - `anthropic/<model>`: Anthropic's API, with `ANTHROPIC_API_KEY`.
 * - `openrouter/<model>`, such as `openrouter/moonshotai/kimi-k2`: OpenRouter, with `OPENROUTER_API_KEY`.
 * - `openai/<model>`: any server that speaks OpenAI's chat completions, with `OPENAI_API_KEY`; OpenAI's own API
 *   unless `OPENAI_BASE_URL` names another, such as Ollama's `http://localhost:11434/v1`.
 * - `chatgpt/<model>`, such as `chatgpt/gpt-6-luna`: your ChatGPT plan, after `bun run login:chatgpt`.
 *
 * Anthropic and OpenRouter say how many tokens a model holds and whether it takes pictures; goodbots asks once per model. For the rest, or while
 * a provider can't be asked, it assumes `GOODBOTS_CONTEXT_WINDOW`, 128000 unless set: set it to what a local model
 * holds, as Ollama cuts a longer prompt without saying so.
 *
 * With `GOODBOTS_OFFLINE` set to the address of a stand-in on this machine, as `bun run dev:offline` sets it, every
 * model is that stand-in, an agent's own included, and no provider is asked anything. Any other address stops
 * goodbots; an empty one counts as unset.
 *
 * Without its key the server still starts; turns then fail until the key is set. An unknown provider fails the
 * turns that name it.
 */
export const layer = Layer.effect(
  Models.Service,
  Effect.gen(function* () {
    const assumed = yield* Config.Int("GOODBOTS_CONTEXT_WINDOW").pipe(Config.withDefault(128_000));
    const chatGpt = yield* ChatGpt.make;
    const offline = yield* Config.option(Config.String("GOODBOTS_OFFLINE"));

    if (Option.isSome(offline) && !local(offline.value)) {
      return yield* Effect.die(
        `GOODBOTS_OFFLINE is "${offline.value}": it must be an address on this machine, such as http://127.0.0.1:4390/v1.`,
      );
    }

    const config = yield* ConfigProvider.ConfigProvider;
    const http = yield* HttpClient.HttpClient;

    // Read each time, as a key can be saved while goodbots runs.
    const keyed = {
      anthropic: isSet("ANTHROPIC_API_KEY"),
      openrouter: isSet("OPENROUTER_API_KEY"),
      // A server of your own may ask for no key.
      openai: Effect.zipWith(isSet("OPENAI_API_KEY"), isSet("OPENAI_BASE_URL"), (a, b) => a || b),
    };

    // Built for each ask, never shared with a turn that runs: what asks next takes the key as it is now.
    const modelLayer = (name: string, keys = config) =>
      Option.match(languageModel(name, chatGpt), {
        onNone: () =>
          Layer.effect(
            LanguageModel.LanguageModel,
            Effect.fail(new ModelNotFound({ model: name })),
          ),
        onSome: (chosen) =>
          Layer.effect(
            LanguageModel.LanguageModel,
            Effect.map(LanguageModel.LanguageModel, ProviderError.failing),
          ).pipe(
            Layer.provide(
              Option.match(offline, {
                onNone: () => chosen,
                onSome: (apiUrl) => standIn(name, apiUrl),
              }),
            ),
            Layer.orDie,
          ),
      }).pipe(
        Layer.provide([Layer.succeed(HttpClient.HttpClient, http), ConfigProvider.layer(keys)]),
      );

    // A provider's answer holds; a failed ask is tried again a minute later.
    const known = yield* Cache.makeWith(
      (name: string) =>
        Option.isSome(offline)
          ? Effect.succeed<About>({ window: Option.none(), sees: Option.none() })
          : aboutOf(name),
      {
        capacity: 256,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.minutes(1)),
      },
    );

    /** The transcript a provider gives, or why it gave none. */
    const tell = <E extends { readonly message: string }>(
      transcript: Effect.Effect<string, E, HttpClient.HttpClient>,
    ) =>
      transcript.pipe(
        Effect.timeout("2 minutes"),
        Effect.mapError(({ message }) => new Models.NotTranscribed({ why: message })),
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.provideService(ConfigProvider.ConfigProvider, config),
      );

    return Models.Service.of({
      isSetUp: (name) =>
        Option.isSome(offline)
          ? Effect.succeed(true)
          : Match.value(Array.headNonEmpty(String.split(name, "/"))).pipe(
              Match.whenOr("anthropic", "openrouter", "openai", (provider) =>
                keyed[provider].pipe(
                  Effect.catch((error) =>
                    Effect.as(Effect.logWarning(`Can't read a key: ${error.message}`), false),
                  ),
                  Effect.provideService(ConfigProvider.ConfigProvider, config),
                ),
              ),
              Match.when("chatgpt", () => chatGpt.isSignedIn),
              Match.orElse(() => Effect.succeed(false)),
            ),
      chain: (names) => Array.map(names, (name) => modelLayer(name)),
      withKey: (name, apiKey) =>
        modelLayer(
          name,
          ConfigProvider.orElse(
            ConfigProvider.fromUnknown(
              Record.fromEntries(
                Array.map(Record.values(SavedKeys.variables), (variable) => [
                  variable,
                  Redacted.value(apiKey),
                ]),
              ),
            ),
            config,
          ),
        ),
      sees: (name) =>
        Cache.get(known, name).pipe(
          Effect.map(({ sees }) => Option.getOrElse(sees, () => true)),
          Effect.orElseSucceed(() => true),
        ),
      transcribe: (name, { bytes, format }) => {
        // The name it came with can say more than the recording does, so it stays here.
        const fileName = `recording.${format}`;
        const mediaType = mediaTypes[format];

        const through = <E extends { readonly message: string }>(
          model: Layer.Layer<TranscriptionModel.TranscriptionModel, E, HttpClient.HttpClient>,
        ) =>
          tell(
            TranscriptionModel.transcribe({ audio: { mediaType, fileName, data: bytes } }).pipe(
              Effect.map(({ text }) => text),
              Effect.provide(model),
            ),
          );

        if (Option.isSome(offline)) {
          return through(
            OpenAiTranscriptionModel.layer({ model: name }).pipe(
              Layer.provide(OpenAiResponsesClient.layer({ apiUrl: offline.value })),
            ),
          );
        }

        if (String.startsWith("chatgpt/")(name)) {
          return tell(
            chatGpt.transcribe(new Blob([new Uint8Array(bytes)], { type: mediaType }), fileName),
          );
        }

        return Option.match(transcriptionModel(name), {
          onNone: () =>
            Effect.fail(new Models.NotTranscribed({ why: "goodbots can't ask this provider" })),
          onSome: through,
        });
      },
      ownServer: Config.option(Config.String("OPENAI_BASE_URL")).pipe(
        Effect.map(Option.flatMap((address) => Option.fromNullishOr(URL.parse(address)?.host))),
        Effect.map(Option.filter((host) => host !== "api.openai.com")),
        Effect.orElseSucceed(() => Option.none()),
        Effect.provideService(ConfigProvider.ConfigProvider, config),
      ),
      window: (names) =>
        Effect.map(
          Effect.forEach(
            names,
            (name) =>
              Cache.get(known, name).pipe(
                Effect.map(({ window }) => Option.getOrElse(window, () => assumed)),
                Effect.orElseSucceed(() => assumed),
              ),
            { concurrency: "unbounded" },
          ),
          (each) => Math.min(...each),
        ),
    });
  }),
).pipe(Layer.provide(FetchHttpClient.layer));

export * as ProviderModels from "./provider-models.ts";
