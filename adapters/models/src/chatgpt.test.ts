import { assert, it } from "@effect/vitest";
import { Deferred, Effect, Exit, Fiber, FileSystem, Layer, Scope } from "effect";
import { FetchHttpClient, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { ChatGpt } from "./chatgpt.ts";

/** An access token that expires a minute after the test starts, so the next request refreshes it. */
const expiring = `header.${Buffer.from(JSON.stringify({ exp: 60 })).toString("base64url")}.signature`;

/** A sign-in about to run out, with an OpenAI that answers its refresh only when the test says so. */
const signedIn = Effect.gen(function* () {
  const asked = yield* Deferred.make<void>();
  const answer = Promise.withResolvers<Response>();
  const urls: Array<string> = [];
  let stored = JSON.stringify({ accessToken: expiring, refreshToken: "refresh-1" });
  let written = "";

  const fetch: typeof globalThis.fetch = Object.assign(
    (url: Parameters<typeof globalThis.fetch>[0]) => {
      urls.push(url.toString());
      Deferred.doneUnsafe(asked, Effect.void);

      return answer.promise;
    },
    { preconnect: globalThis.fetch.preconnect },
  );

  const scope = yield* Scope.make();

  const account = yield* ChatGpt.make.pipe(
    Scope.provide(scope),
    Effect.provide(
      Layer.mergeAll(
        FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch))),
        FileSystem.layerNoop({
          readFileString: () => Effect.sync(() => stored),
          writeFileString: (_, text) =>
            Effect.sync(() => {
              written = text;
            }),
          chmod: () => Effect.void,
          rename: () =>
            Effect.sync(() => {
              stored = written;
            }),
        }),
      ),
    ),
  );

  return {
    sign: account.authorize(HttpClientRequest.get(ChatGpt.apiUrl)),
    asked: Deferred.await(asked),
    answer: Effect.sync(() =>
      answer.resolve(Response.json({ access_token: "access-2", refresh_token: "refresh-2" })),
    ),
    refuse: Effect.sync(() => answer.resolve(new Response(null, { status: 400 }))),
    transcribe: account.transcribe(new Blob(["OggS"]), "recording.ogg"),
    urls,
    stop: Scope.close(scope, Exit.void),
    stored: Effect.sync(() => stored),
  };
});

it.effect(
  "stops a request at once while OpenAI refreshes its sign-in, and saves the new one before goodbots stops",
  () =>
    Effect.gen(function* () {
      const { sign, asked, answer, stop, stored } = yield* signedIn;
      const request = yield* Effect.forkChild(sign);

      yield* asked;
      yield* Fiber.interrupt(request);

      const stopping = yield* Effect.forkChild(stop, { startImmediately: true });

      yield* answer;
      yield* Fiber.join(stopping);

      assert.strictEqual(
        yield* stored,
        JSON.stringify({ accessToken: "access-2", refreshToken: "refresh-2" }),
      );
    }),
);

it.effect(
  "sends every waiting request unsigned when OpenAI doesn't refresh the sign-in in 30 seconds",
  () =>
    Effect.gen(function* () {
      const { sign, asked } = yield* signedIn;
      const requests = yield* Effect.forkChild(Effect.all([sign, sign], { concurrency: 2 }));

      yield* asked;
      yield* TestClock.adjust("30 seconds");

      for (const { headers } of yield* Fiber.join(requests)) {
        assert.isUndefined(headers["authorization"]);
      }
    }),
);

it.effect("keeps a recording here when OpenAI doesn't refresh the sign-in", () =>
  Effect.gen(function* () {
    const { transcribe, refuse, urls } = yield* signedIn;

    yield* refuse;

    const { message } = yield* Effect.flip(transcribe);

    assert.strictEqual(message, "goodbots isn't signed in to ChatGPT");
    assert.deepStrictEqual(urls, ["https://auth.openai.com/oauth/token"]);
  }),
);
