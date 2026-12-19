import { assert, it } from "@effect/vitest";
import { Web } from "@goodbots/core/web";
import { HttpWeb } from "@goodbots/web-http/http-web";
import { ConfigProvider, Effect, Layer, Option, Redacted, Result } from "effect";
import { FetchHttpClient } from "effect/http";

/** What Exa answers a search with, cut to the fields goodbots reads plus some it doesn't. */
const exaAnswer = {
  requestId: "b5947044c4b78efa9552a7c89b306d95",
  results: [
    {
      id: "https://flights.example/rio",
      title: "Flights to Rio",
      url: "https://flights.example/rio",
      publishedDate: "2026-11-02T08:30:00.000Z",
      author: null,
      highlights: ["Direct from Lisbon, daily.", "From 480 EUR."],
    },
    { id: "x", title: null, url: "https://fares.example/gig", highlights: ["a".repeat(600)] },
    { id: "z", title: "", url: "https://fares.example/sdu", highlights: [`${"a".repeat(499)}😀`] },
    {
      id: "w",
      title: "Bare",
      url: "https://fares.example/bare",
      publishedDate: null,
      highlights: null,
    },
    { id: "y", title: "Not a page", url: "ftp://files.example/fares", highlights: [] },
  ],
  costDollars: { total: 0.007 },
};

/** A stand-in for Exa on this machine that answers each search as `answer` says, and keeps what it was asked. */
const exa = (answer: () => Response) =>
  Effect.gen(function* () {
    const asked: Array<unknown> = [];

    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          fetch: async (request) => {
            asked.push([
              new URL(request.url).pathname,
              request.headers.get("x-api-key"),
              await request.json(),
            ]);

            return answer();
          },
        }),
      ),
      (running) => Effect.promise(() => running.stop(true)),
    );

    const web = yield* Web.Service.pipe(
      Effect.provide(
        HttpWeb.layerWith({
          exaKey: Option.some(Redacted.make("placeholder-not-a-key")),
          exaUrl: `http://127.0.0.1:${server.port}`,
        }),
      ),
      Effect.provide(FetchHttpClient.layer),
    );

    return { asked, searcher: yield* Effect.fromOption(web.searcher) };
  });

it.live(
  "searches with Exa: asks for passages of up to 500 characters, and reads each result's title, address, day and extract, leaving out an address goodbots wouldn't open",
  () =>
    Effect.gen(function* () {
      const { asked, searcher } = yield* exa(() => Response.json(exaAnswer));

      const hits = yield* searcher.search("rio flights", 3);

      assert.strictEqual(searcher.name, "Exa");
      assert.deepStrictEqual(asked, [
        [
          "/search",
          "placeholder-not-a-key",
          { query: "rio flights", numResults: 3, contents: { highlights: { maxCharacters: 500 } } },
        ],
      ]);
      assert.deepStrictEqual<ReadonlyArray<unknown>>(hits, [
        {
          title: "Flights to Rio",
          url: "https://flights.example/rio",
          snippet: "Direct from Lisbon, daily. … From 480 EUR.",
          published: "2026-11-02",
        },
        {
          title: "https://fares.example/gig",
          url: "https://fares.example/gig",
          snippet: "a".repeat(500),
        },
        {
          title: "https://fares.example/sdu",
          url: "https://fares.example/sdu",
          snippet: "a".repeat(499),
        },
        { title: "Bare", url: "https://fares.example/bare", snippet: "" },
      ]);
    }).pipe(Effect.scoped),
);

it.live(
  "tells the agent why Exa gave no results: its key, its limits, or an answer it can't use",
  () =>
    Effect.gen(function* () {
      const reasons = yield* Effect.forEach(
        [
          new Response("{}", { status: 401 }),
          new Response("{}", { status: 403 }),
          new Response("{}", { status: 402 }),
          new Response("{}", { status: 429 }),
          new Response("{}", { status: 503 }),
          new Response("{}", { status: 400 }),
          new Response("<html>", { status: 200 }),
          Response.json({ results: "none" }),
        ],
        (answer) =>
          Effect.gen(function* () {
            const { searcher } = yield* exa(() => answer);
            const failed = yield* Effect.flip(searcher.search("rio", 5));

            return failed.reason;
          }),
      );

      assert.deepStrictEqual(reasons, [
        "refused",
        "refused",
        "limited",
        "limited",
        "unavailable",
        "unavailable",
        "unavailable",
        "unavailable",
      ]);
    }).pipe(Effect.scoped),
);

it.effect(
  "has Exa's search with EXA_API_KEY set, and none without it, with an empty one, or offline",
  () =>
    Effect.gen(function* () {
      const names = yield* Effect.forEach(
        [
          { EXA_API_KEY: "placeholder-not-a-key" },
          {},
          { EXA_API_KEY: "" },
          { EXA_API_KEY: "placeholder-not-a-key", GOODBOTS_OFFLINE: "http://127.0.0.1:4390/v1" },
        ],
        (settings) =>
          Web.Service.pipe(
            Effect.map(({ searcher }) =>
              Result.getOrElse(
                Result.fromOption(
                  Option.map(searcher, ({ name }) => name),
                  () => "none",
                ),
                (none) => none,
              ),
            ),
            Effect.provide(
              HttpWeb.layer.pipe(
                Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(settings))),
              ),
            ),
          ),
      );

      assert.deepStrictEqual(names, ["Exa", "none", "none", "none"]);
    }),
);
