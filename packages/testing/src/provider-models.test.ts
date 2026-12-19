import { assert, it } from "@effect/vitest";
import { Models } from "@goodbots/core/models";
import { ProviderModels } from "@goodbots/models/provider-models";
import { StandIn } from "@goodbots/models/stand-in";
import {
  Array,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Result,
  Schema,
  Stream,
} from "effect";
import { LanguageModel, Tool, Toolkit } from "effect/ai";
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

it.effect(
  "offline, sends every model to the stand-in, an agent's own included, and asks no provider anything",
  () => {
    const { asked, fetch } = providers(() =>
      Response.json({
        id: "chatcmpl-stand-in",
        object: "chat.completion",
        created: 1,
        model: "stand-in",
        choices: [
          { index: 0, message: { role: "assistant", content: "Hi." }, finish_reason: "stop" },
        ],
      }),
    );

    return Effect.gen(function* () {
      const models = yield* Models.Service;
      const names = ["anthropic/claude-x", "openrouter/moonshotai/kimi-k2", "chatgpt/gpt-x"];

      const answers = yield* Effect.forEach(models.chain(names), (model) =>
        LanguageModel.generateText({ prompt: "Hi" }).pipe(
          Effect.map(({ text }) => text),
          Effect.provide(model),
        ),
      );

      const window = yield* models.window(names);

      assert.deepStrictEqual(answers, ["Hi.", "Hi.", "Hi."]);
      assert.strictEqual(window, 128_000);
      assert.deepStrictEqual(
        asked,
        Array.makeBy(3, () => "http://127.0.0.1:4390/v1/chat/completions"),
      );
    }).pipe(Effect.provide(modelsWith(fetch, { GOODBOTS_OFFLINE: "http://127.0.0.1:4390/v1" })));
  },
);

it.effect("refuses to start offline with a stand-in that isn't on this machine", () =>
  Effect.gen(function* () {
    const started = yield* Effect.exit(
      Layer.build(
        modelsWith(providers(known).fetch, { GOODBOTS_OFFLINE: "https://api.openai.com/v1" }),
      ),
    );

    assert.isTrue(Exit.hasDies(started));
  }).pipe(Effect.scoped),
);

/** The real fetch, for this machine only: were the offline setting to stop holding, nothing reaches a provider. */
const onThisMachine: typeof globalThis.fetch = Object.assign(
  (...[url, init]: Parameters<typeof globalThis.fetch>) =>
    new URL(url.toString()).hostname === "127.0.0.1"
      ? globalThis.fetch(url, init)
      : Promise.reject(new Error(`Refused to leave this machine: ${url.toString()}`)),
  { preconnect: globalThis.fetch.preconnect },
);

const Book = Tool.make("Book", {
  parameters: Schema.Struct({ name: Schema.String }),
  success: Schema.String,
});

it.live(
  "the stand-in answers the adapter with what you said, with the tool calls you wrote, and with a tool's result",
  () =>
    Effect.gen(function* () {
      const standIn = yield* Effect.acquireRelease(
        Effect.sync(() => StandIn.serve(() => undefined)),
        (server) => Effect.promise(() => server.stop(true)),
      );

      const toolkit = yield* Toolkit.make(Book).pipe(
        Effect.provide(
          Toolkit.make(Book).toLayer({ Book: ({ name }) => Effect.succeed(`${name} is booked.`) }),
        ),
      );

      const answers = yield* Effect.gen(function* () {
        const said = yield* LanguageModel.generateText({ prompt: "Hi" });

        const streamed = yield* LanguageModel.streamText({
          prompt: 'Please\ncall Book {"name":"Sofi"}',
          toolkit,
        }).pipe(Stream.runCollect);

        const quoted = yield* LanguageModel.generateText({ prompt: 'call Book {"name":"Sofi"}' });

        return [
          said.text,
          Array.filterMap(streamed, (part) =>
            part.type === "tool-call" || part.type === "tool-result"
              ? Result.succeed([
                  part.type,
                  part.name,
                  part.type === "tool-call" ? part.params : part.result,
                ])
              : Result.failVoid,
          ),
          quoted.text,
        ];
      }).pipe(
        Effect.provide(
          Layer.unwrap(
            Effect.map(Models.Service, (models) =>
              Array.headNonEmpty(models.chain(["anthropic/claude-x"])),
            ),
          ).pipe(
            Layer.provideMerge(
              modelsWith(onThisMachine, {
                GOODBOTS_OFFLINE: `http://127.0.0.1:${standIn.port}/v1`,
              }),
            ),
          ),
        ),
      );

      assert.deepStrictEqual(answers, [
        "You said: Hi",
        [
          ["tool-call", "Book", { name: "Sofi" }],
          ["tool-result", "Book", "Sofi is booked."],
        ],
        // Without tools on offer, a `call` line is only text: a summary's prompt quotes them.
        'You said: call Book {"name":"Sofi"}',
      ]);
    }).pipe(Effect.scoped),
);

it.effect("asks Anthropic to cache the prompt", () => {
  const sent: Array<unknown> = [];

  const fetch: typeof globalThis.fetch = Object.assign(
    async (...[, init]: Parameters<typeof globalThis.fetch>) => {
      sent.push(await new Response(init?.body).json());

      return new Response("Not this time", { status: 400 });
    },
    { preconnect: globalThis.fetch.preconnect },
  );

  return Effect.gen(function* () {
    // Streamed, as every request core makes is.
    yield* LanguageModel.streamText({ prompt: "Hi" }).pipe(
      Stream.runDrain,
      Effect.provide(
        Layer.unwrap(
          Effect.map(Models.Service, (models) =>
            Array.headNonEmpty(models.chain(["anthropic/claude-x"])),
          ),
        ),
      ),
      Effect.exit,
    );

    assert.containSubset(sent, [
      { model: "claude-x", cache_control: { type: "ephemeral" }, stream: true },
    ]);
  }).pipe(Effect.provide(modelsWith(fetch)));
});
