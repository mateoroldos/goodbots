import { assert, it } from "@effect/vitest";
import { ModelCheck } from "@goodbots/core/model-check";
import { Settings } from "@goodbots/core/settings";
import type { Array } from "effect";
import { ConfigProvider, Effect, Fiber, FileSystem, Layer, Option, Predicate } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { ProviderModels } from "./provider-models.ts";

/** An OpenAI-compatible server's answer that says `text`. */
const says = (text: string) =>
  new Response(
    [
      { choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    ]
      .map((chunk) => ({
        id: "chatcmpl-1",
        object: "chat.completion.chunk",
        created: 1,
        model: "a",
        ...chunk,
      }))
      .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
      .join("") + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );

/** Runs `run` for an install that thinks with `model`, on providers that answer as `answer` says, and counts asks. */
const checking = <A, E>(
  model: Array.NonEmptyReadonlyArray<string> | (() => Array.NonEmptyReadonlyArray<string>),
  environment: Record<string, string>,
  answer: (asked: number) => Response | Promise<Response>,
  run: (check: ModelCheck.Interface) => Effect.Effect<A, E>,
) => {
  let asked = 0;

  const fetch: typeof globalThis.fetch = Object.assign(
    () => {
      asked += 1;

      return Promise.resolve(answer(asked));
    },
    { preconnect: globalThis.fetch.preconnect },
  );

  return ModelCheck.Service.use((check) =>
    Effect.map(run(check), (result) => ({ result, asked })),
  ).pipe(
    Effect.provide(
      ModelCheck.layer.pipe(
        Layer.provide([
          ProviderModels.layer,
          Layer.succeed(Settings.Service)(
            Settings.Service.of({
              current: Effect.sync(() => ({
                model: Predicate.isFunction(model) ? model() : model,
                isModelOpen: false,
                rules: {},
                connections: [],
                warnings: [],
              })),
              addConnection: () => Effect.void,
              changeConnection: () => Effect.void,
              chooseModel: () => Effect.void,
              setTimezone: () => Effect.void,
            }),
          ),
        ]),
        Layer.provide([
          Layer.succeed(FetchHttpClient.Fetch, fetch),
          FileSystem.layerNoop({ exists: () => Effect.succeed(false) }),
          ConfigProvider.layer(ConfigProvider.fromUnknown(environment)),
        ]),
      ),
    ),
  );
};

const local = { OPENAI_BASE_URL: "http://127.0.0.1:9/v1" };

const both = (check: ModelCheck.Interface) => Effect.all([check.setUp, check.ask]);

it.effect.each([
  ["anthropic/claude-x", { ANTHROPIC_API_KEY: "" }],
  ["openrouter/moonshotai/kimi-k2", {}],
  ["openai/gpt-x", {}],
  ["chatgpt/gpt-x", { OPENAI_API_KEY: "sk-placeholder-not-a-key" }],
  ["nowhere/x", {}],
] as const)("sends nothing to %s without its key or sign-in", ([model, environment]) =>
  Effect.gen(function* () {
    const { result, asked } = yield* checking([model], environment, () => says("Hello"), both);

    assert.deepStrictEqual(result, [
      Option.none(),
      ModelCheck.Answer.cases.NotSetUp.make({ model }),
    ]);
    assert.strictEqual(asked, 0);
  }),
);

it.effect("names the model that answered: the next one that is set up when the first fails", () =>
  Effect.gen(function* () {
    const { result, asked } = yield* checking(
      ["anthropic/unset", "openai/a", "openai/b"],
      local,
      (asked) => (asked === 1 ? new Response("{}", { status: 401 }) : says("Hello")),
      both,
    );

    assert.deepStrictEqual(result, [
      Option.some("openai/a"),
      ModelCheck.Answer.cases.Answered.make({ model: "openai/b", said: "Hello" }),
    ]);
    assert.strictEqual(asked, 2);
  }),
);

it.effect.each([
  ["signedOut", () => new Response("{}", { status: 401 })],
  ["limited", () => new Response("{}", { status: 429 })],
  ["unreachable", () => new Response("{}", { status: 503 })],
  ["refused", () => new Response("{}", { status: 400 })],
  ["emptyReply", () => says("")],
] as const)("says %s when that is why no model answered", ([reason, answer]) =>
  Effect.gen(function* () {
    const { result } = yield* checking(["openai/a"], local, answer, (check) => check.ask);

    assert.containSubset(
      result,
      ModelCheck.Answer.cases.Failed.make({ model: "openai/a", reason }),
    );
  }),
);

it.effect("gives up on a model that doesn't answer in half a minute", () =>
  Effect.gen(function* () {
    const { result } = yield* checking(
      ["openai/a"],
      local,
      () => Promise.withResolvers<Response>().promise,
      (check) =>
        Effect.gen(function* () {
          const asking = yield* Effect.forkChild(check.ask);

          yield* TestClock.adjust("30 seconds");

          return yield* Fiber.join(asking);
        }),
    );

    assert.deepStrictEqual(
      result,
      ModelCheck.Answer.cases.Failed.make({ model: "openai/a", reason: "unreachable" }),
    );
  }),
);

it.effect("remembers what the last check found, until the models set up are others", () => {
  let model: Array.NonEmptyReadonlyArray<string> = ["openai/a"];

  return Effect.gen(function* () {
    const { result } = yield* checking(
      () => model,
      local,
      () => new Response("{}", { status: 503 }),
      (check) =>
        Effect.gen(function* () {
          const before = yield* check.last;
          const answer = yield* check.ask;
          const after = yield* check.last;

          model = ["openai/b"];

          return { before, answer, after, changed: yield* check.last };
        }),
    );

    assert.deepStrictEqual(result.before, Option.none());
    assert.deepStrictEqual(result.after, Option.some(result.answer));
    assert.deepStrictEqual(result.changed, Option.none());
  });
});
