import { assert, it } from "@effect/vitest";
import { Models } from "@goodbots/core/models";
import { ProviderModels } from "@goodbots/models/provider-models";
import { ConfigProvider, Effect, FileSystem, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";

/** Answers each ask for a model's window as `answer` says, and counts the asks. */
const providers = (answer: (url: string, count: number) => Response) => {
  const asked: Array<string> = [];

  // FetchHttpClient calls it as fetch(url, init), with a URL.
  const fetch: typeof globalThis.fetch = Object.assign(
    (url: Parameters<typeof globalThis.fetch>[0]) => {
      asked.push(url.toString());

      return Promise.resolve(answer(url.toString(), asked.length));
    },
    { preconnect: globalThis.fetch.preconnect },
  );

  return { asked, fetch };
};

/** The adapter on `fetch`, with placeholder keys and no file system. */
const modelsWith = (fetch: typeof globalThis.fetch, settings: Record<string, string> = {}) =>
  ProviderModels.layer.pipe(
    Layer.provide([
      Layer.succeed(FetchHttpClient.Fetch, fetch),
      FileSystem.layerNoop({}),
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          GOODBOTS_MODEL: "anthropic/claude-x",
          ANTHROPIC_API_KEY: "sk-placeholder-not-a-key",
          OPENROUTER_API_KEY: "sk-placeholder-not-a-key",
          ...settings,
        }),
      ),
    ]),
  );

/** Anthropic's and OpenRouter's answers, with fields goodbots doesn't read. */
const known = (url: string) =>
  url.startsWith("https://api.anthropic.com/v1/models/claude-x")
    ? Response.json({ id: "claude-x", lifecycle: "something-new", max_input_tokens: 200_000 })
    : url.startsWith("https://openrouter.ai/api/v1/model/moonshotai/kimi-k2")
      ? Response.json({ data: { id: "moonshotai/kimi-k2", context_length: 32_768, new: true } })
      : new Response("Not found", { status: 404 });

it.effect(
  "asks Anthropic and OpenRouter once per model, assumes the rest, and gives a chain its smallest window",
  () => {
    const { asked, fetch } = providers(known);

    return Effect.gen(function* () {
      const models = yield* Models.Service;

      const windows = yield* Effect.all([
        models.window(["anthropic/claude-x"]),
        models.window(["openrouter/moonshotai/kimi-k2"]),
        models.window(["openai/gpt-x"]),
        models.window(["anthropic/unknown"]),
        models.window(["anthropic/claude-x", "openrouter/moonshotai/kimi-k2"]),
        models.window([]),
      ]);

      // A refusal holds: the unknown model isn't asked again after a minute.
      yield* TestClock.adjust("61 seconds");
      yield* models.window(["anthropic/unknown"]);

      assert.deepStrictEqual(windows, [200_000, 32_768, 64_000, 64_000, 32_768, 200_000]);
      assert.lengthOf(asked, 3);
    }).pipe(Effect.provide(modelsWith(fetch, { GOODBOTS_CONTEXT_WINDOW: "64000" })));
  },
);

it.effect("assumes 128000 while a provider can't be reached, and asks again a minute later", () => {
  const { asked, fetch } = providers((url, count) =>
    count === 1 ? new Response("Unavailable", { status: 503 }) : known(url),
  );

  return Effect.gen(function* () {
    const models = yield* Models.Service;

    const before = yield* models.window(["anthropic/claude-x"]);

    yield* TestClock.adjust("30 seconds");

    const meanwhile = yield* models.window(["anthropic/claude-x"]);

    yield* TestClock.adjust("31 seconds");

    const after = yield* models.window(["anthropic/claude-x"]);

    assert.deepStrictEqual([before, meanwhile, after], [128_000, 128_000, 200_000]);
    assert.lengthOf(asked, 2);
  }).pipe(Effect.provide(modelsWith(fetch)));
});
