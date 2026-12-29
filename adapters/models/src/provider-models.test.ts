import { assert, it } from "@effect/vitest";
import { Models } from "@goodbots/core/models";
import { ProviderModels } from "./provider-models.ts";
import { StandIn } from "./stand-in.ts";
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
  const sent: Array<ConstructorParameters<typeof Response>[0]> = [];

  // FetchHttpClient calls it as fetch(url, init), with a URL.
  const fetch: typeof globalThis.fetch = Object.assign(
    (url: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      asked.push(url.toString());
      sent.push(init?.body);

      return Promise.resolve(answer(url.toString(), asked.length));
    },
    { preconnect: globalThis.fetch.preconnect },
  );

  return { asked, sent, fetch };
};

/** The adapter on `fetch`, with placeholder keys, and no files but what `files` reads. */
const modelsWith = (
  fetch: typeof globalThis.fetch,
  settings: Record<string, string> = {},
  files: Partial<FileSystem.FileSystem> = {},
) =>
  ProviderModels.layer.pipe(
    Layer.provide([
      Layer.succeed(FetchHttpClient.Fetch, fetch),
      FileSystem.layerNoop(files),
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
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
    ? Response.json({
        id: "claude-x",
        lifecycle: "something-new",
        max_input_tokens: 200_000,
        capabilities: { image_input: { supported: true }, new: 1 },
      })
    : url.startsWith("https://openrouter.ai/api/v1/model/moonshotai/kimi-k2")
      ? Response.json({
          data: {
            id: "moonshotai/kimi-k2",
            context_length: 32_768,
            architecture: { input_modalities: ["text"] },
            new: true,
          },
        })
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
      ]);

      // A refusal holds: the unknown model isn't asked again after a minute.
      yield* TestClock.adjust("61 seconds");
      yield* models.window(["anthropic/unknown"]);

      assert.deepStrictEqual(windows, [200_000, 32_768, 64_000, 64_000, 32_768]);
      assert.lengthOf(asked, 3);
    }).pipe(Effect.provide(modelsWith(fetch, { GOODBOTS_CONTEXT_WINDOW: "64000" })));
  },
);

it.effect(
  "says which models see pictures, in the same ask, and that one may when nobody says",
  () => {
    const { asked, fetch } = providers(known);

    return Effect.gen(function* () {
      const models = yield* Models.Service;

      yield* models.window(["anthropic/claude-x"]);

      const names = ["anthropic/claude-x", "openrouter/moonshotai/kimi-k2", "openai/gpt-x"];

      assert.deepStrictEqual(yield* Effect.forEach(names, models.sees), [true, false, true]);
      assert.lengthOf(asked, 2);
    }).pipe(Effect.provide(modelsWith(fetch)));
  },
);

it.effect.each([
  ["can't be reached", 503],
  ["refuses the key", 401],
] as const)("assumes 128000 while a provider %s, and asks again a minute later", ([, status]) => {
  const { asked, fetch } = providers((url, count) =>
    count === 1 ? new Response("No", { status }) : known(url),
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

      const names = Array.make(
        "anthropic/claude-x",
        "openrouter/moonshotai/kimi-k2",
        "chatgpt/gpt-x",
      );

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

/** How each provider's reply begins, on its own wire: enough for its adapter to stream `Sofi`. */
const begun = {
  anthropic: [
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-x",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Sofi" } },
  ],
  chatgpt: [
    { type: "response.created", response: { id: "resp_1", model: "gpt-x", created_at: 1 } },
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { type: "message", id: "msg_1", role: "assistant", status: "in_progress", content: [] },
    },
    {
      type: "response.output_text.delta",
      item_id: "msg_1",
      output_index: 0,
      content_index: 0,
      delta: "Sofi",
    },
  ],
  chat: [
    {
      id: "chatcmpl-1",
      object: "chat.completion.chunk",
      created: 1,
      model: "a",
      choices: [{ index: 0, delta: { role: "assistant", content: "Sofi" }, finish_reason: null }],
    },
  ],
};

/** ChatGPT's word that its reply failed. */
const failed = (error: { code: string; message: string } | null) => ({
  type: "response.failed",
  response: { id: "resp_1", model: "gpt-x", created_at: 1, output: [], error },
});

it.effect.each([
  [
    "anthropic/claude-x",
    "Internal provider error: Overloaded",
    begun.anthropic,
    { type: "error", error: { type: "overloaded_error", message: "Overloaded" }, request_id: null },
  ],
  [
    "chatgpt/gpt-x",
    "Rate limit exceeded",
    begun.chatgpt,
    failed({ code: "rate_limit_exceeded", message: "Slow down" }),
  ],
  ["chatgpt/gpt-x", "Internal provider error: Server error", begun.chatgpt, failed(null)],
  [
    "chatgpt/gpt-x",
    "Invalid request. Your input exceeds the context window",
    begun.chatgpt,
    {
      type: "error",
      code: "context_length_exceeded",
      message: "Your input exceeds the context window",
      param: null,
    },
  ],
  [
    "openrouter/moonshotai/kimi-k2",
    "Internal provider error: Provider disconnected",
    begun.chat,
    {
      ...begun.chat[0],
      error: { code: 502, message: "Provider disconnected" },
      choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }],
    },
  ],
  [
    "openai/gpt-x",
    "InvalidKey: Verify your API key is correct. Wrong key",
    begun.chat,
    { error: { type: "invalid_request_error", code: "invalid_api_key", message: "Wrong key" } },
  ],
  [
    "openai/gpt-x",
    "Quota exhausted. Check your account billing and usage limits.",
    begun.chat,
    { error: { type: "insufficient_quota", code: "insufficient_quota", message: "No credit" } },
  ],
  [
    "openai/gpt-x",
    "Rate limit exceeded",
    begun.chat,
    { ...begun.chat[0], choices: [], error: { type: "None", code: "429", message: "Slow down" } },
  ],
  [
    "openai/gpt-x",
    "Internal provider error: out of memory",
    begun.chat,
    { error: "out of memory" },
  ],
] as const)("fails %s's stream mid-reply, and says %s", ([model, why, start, error]) => {
  const { fetch } = providers(
    () =>
      new Response(
        [...start, error].map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
        { headers: { "content-type": "text/event-stream" } },
      ),
  );

  return Effect.gen(function* () {
    const models = yield* Models.Service;
    const heard: Array<string> = [];

    const failure = yield* LanguageModel.streamText({ prompt: "Hi" }).pipe(
      Stream.runForEach((part) =>
        Effect.sync(() => part.type === "text-delta" && heard.push(part.delta)),
      ),
      Effect.provide(Array.headNonEmpty(models.chain([model]))),
      Effect.flip,
    );

    assert.deepStrictEqual(heard, ["Sofi"]);
    assert.strictEqual(failure.message, `ProviderModels.streamText: ${why}`);
  }).pipe(Effect.provide(modelsWith(fetch)));
});

/** Asks `model`, with Book to call, when its server sends `events`, then closes the connection or breaks it. */
const answered = (model: string, events: ReadonlyArray<unknown>, breaks = false) => {
  const sent = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

  const { fetch } = providers(
    () =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(new TextEncoder().encode(sent)),
          pull: (controller) =>
            breaks ? controller.error(new Error("socket closed")) : controller.close(),
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  );

  return Effect.gen(function* () {
    const models = yield* Models.Service;

    const toolkit = yield* Toolkit.make(Book).pipe(
      Effect.provide(
        Toolkit.make(Book).toLayer({ Book: ({ name }) => Effect.succeed(`${name} is booked.`) }),
      ),
    );

    return yield* LanguageModel.streamText({ prompt: "Hi", toolkit }).pipe(
      Stream.runCollect,
      Effect.provide(Array.headNonEmpty(models.chain([model]))),
    );
  }).pipe(Effect.provide(modelsWith(fetch)));
};

it.effect.each(
  Array.flatMap(
    [
      { model: "anthropic/claude-x", start: begun.anthropic },
      { model: "chatgpt/gpt-x", start: begun.chatgpt },
      { model: "openrouter/moonshotai/kimi-k2", start: begun.chat },
      { model: "openai/gpt-x", start: begun.chat },
    ],
    (reply) => [
      { ...reply, how: "closes" },
      { ...reply, how: "breaks" },
    ],
  ),
)("fails $model's stream when its connection $how mid-reply", ({ model, start, how }) =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(answered(model, start, how === "breaks"));

    assert.strictEqual(
      failure.message,
      "ProviderModels.streamText: Internal provider error: The reply was cut short",
    );
  }),
);

it.effect.each(["openai/gpt-x", "openrouter/moonshotai/kimi-k2"])(
  "keeps a reply of %s whose connection breaks once it finished",
  (model) =>
    Effect.gen(function* () {
      const parts = yield* answered(
        model,
        [
          ...begun.chat,
          {
            ...begun.chat[0],
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          },
        ],
        true,
      );

      assert.deepStrictEqual(
        Array.filterMap(parts, (part) =>
          part.type === "finish" ? Result.succeed(part.reason) : Result.failVoid,
        ),
        ["stop"],
      );
    }),
);

it.effect("fails a reply cut short whose every chunk has a blank finish_reason", () =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(
      answered("openai/gpt-x", [
        {
          ...begun.chat[0],
          choices: [{ index: 0, delta: { content: "Sofi" }, finish_reason: "" }],
        },
      ]),
    );

    assert.include(failure.message, "The reply was cut short");
  }),
);

/** The last chunk of a reply that calls `called`. */
const calling = (called: { readonly name?: string; readonly arguments: string }) => ({
  ...begun.chat[0],
  choices: [
    {
      index: 0,
      delta: { tool_calls: [{ index: 0, id: "call-1", type: "function", function: called }] },
      finish_reason: "tool_calls",
    },
  ],
});

it.effect(
  "runs the calls of a compatible server that finishes its reply but never says [DONE]",
  () =>
    Effect.gen(function* () {
      const parts = yield* answered("openai/gpt-x", [
        ...begun.chat,
        calling({ name: "Book", arguments: '{"name":"Sofi"}' }),
      ]);

      assert.deepStrictEqual(
        Array.filterMap(parts, (part) =>
          part.type === "tool-result" ? Result.succeed(part.result) : Result.failVoid,
        ),
        ["Sofi is booked."],
      );
    }),
);

it.effect("keeps why a call the model wrote wrong can't be read", () =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(
      answered("openrouter/moonshotai/kimi-k2", [calling({ arguments: "{}" })]),
    );

    assert.include(failure.message, "Received tool call delta without a tool call name");
  }),
);

it.effect("has OpenAI write out a recording, and tells it nothing of the name it came with", () => {
  const { asked, sent, fetch } = providers(() => Response.json({ text: "Two words" }));

  return Effect.gen(function* () {
    const models = yield* Models.Service;
    const recording = { bytes: Uint8Array.of(1, 2), format: "ogg" } as const;
    const text = yield* models.transcribe("openai/gpt-transcribe", recording);
    const other = yield* Effect.flip(models.transcribe("anthropic/claude-x", recording));
    const form = yield* Effect.promise(() => new Response(sent[0]).text());

    assert.strictEqual(text, "Two words");
    assert.deepStrictEqual(asked, ["https://api.openai.com/v1/audio/transcriptions"]);
    assert.include(form, 'name="file"; filename="recording.ogg"');
    assert.strictEqual(other.why, "goodbots can't ask this provider");
  }).pipe(Effect.provide(modelsWith(fetch)));
});

it.effect("has the ChatGPT plan you signed in to write out a recording, signed as goodbots", () => {
  const signedFor: Array<string | null> = [];

  const { asked, sent, fetch } = providers(() =>
    Response.json({ text: "Two words", asset_ttl: "30d" }),
  );

  const signing = Object.assign(
    (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      signedFor.push(new Headers(init?.headers).get("authorization"));

      return fetch(url, init);
    },
    { preconnect: fetch.preconnect },
  );

  return Effect.gen(function* () {
    const models = yield* Models.Service;
    const recording = { bytes: Uint8Array.of(1, 2), format: "m4a" } as const;
    const text = yield* models.transcribe("chatgpt/transcribe", recording);
    const form = yield* Effect.promise(() => new Response(sent[0]).text());

    assert.strictEqual(text, "Two words");
    assert.deepStrictEqual(asked, ["https://chatgpt.com/backend-api/transcribe"]);
    assert.deepStrictEqual(signedFor, ["Bearer not-a-token"]);
    assert.include(form, 'name="file"; filename="recording.m4a"');
  }).pipe(
    Effect.provide(
      modelsWith(
        signing,
        {},
        {
          readFileString: () =>
            Effect.succeed(JSON.stringify({ accessToken: "not-a-token", refreshToken: "none" })),
        },
      ),
    ),
  );
});
