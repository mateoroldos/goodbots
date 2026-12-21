import { assert, it } from "@effect/vitest";
import { Web } from "@goodbots/core/web";
import { HttpWeb } from "@goodbots/web-http/http-web";
import { ConfigProvider, Effect, Exit, Layer, Option, Redacted } from "effect";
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

type Service = "exa" | "brave" | "searxng";

/**
 * A stand-in on this machine for the search service `service`, which answers each search as `answer` says and keeps
 * what it was asked: the method, the path, the key and the body.
 */
const standIn = (service: Service, answer: () => Response) =>
  Effect.gen(function* () {
    const asked: Array<unknown> = [];

    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          fetch: async (request) => {
            const { pathname, search } = new URL(request.url);

            asked.push([
              request.method,
              `${pathname}${search}`,
              request.headers.get("x-api-key") ?? request.headers.get("x-subscription-token"),
              await request.text(),
            ]);

            return answer();
          },
        }),
      ),
      (running) => Effect.promise(() => running.stop(true)),
    );

    const address = `http://127.0.0.1:${server.port}`;
    const key = Option.some(Redacted.make("placeholder-not-a-key"));

    const settings = {
      exa: { exaKey: key, exaUrl: address },
      brave: { braveKey: key, braveUrl: address },
      // A SearXNG often sits under a path.
      searxng: { searxng: Option.some(new URL(`${address}/searxng?theme=simple#top`)) },
    }[service];

    const web = yield* Web.Service.pipe(
      Effect.provide(HttpWeb.layerWith(settings)),
      Effect.provide(FetchHttpClient.layer),
    );

    return { asked, searcher: yield* Effect.fromOption(web.searcher) };
  });

it.live(
  "searches with Exa: asks for passages of up to 500 characters, and reads each result's title, address, day and extract, leaving out an address goodbots wouldn't open",
  () =>
    Effect.gen(function* () {
      const { asked, searcher } = yield* standIn("exa", () => Response.json(exaAnswer));

      const hits = yield* searcher.search("rio flights", 4);

      assert.strictEqual(searcher.name, "Exa");
      assert.deepStrictEqual(asked, [
        [
          "POST",
          "/search",
          "placeholder-not-a-key",
          '{"query":"rio flights","numResults":4,"contents":{"highlights":{"maxCharacters":500}}}',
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
  "tells the agent why a service gave no results: its key or settings, its limits, or an answer it can't use",
  () =>
    Effect.gen(function* () {
      const told = yield* Effect.forEach(
        [
          ["exa", new Response("{}", { status: 401 })],
          ["exa", new Response("{}", { status: 403 })],
          ["exa", new Response("{}", { status: 402 })],
          ["exa", new Response("{}", { status: 429 })],
          ["exa", new Response("{}", { status: 503 })],
          ["exa", new Response("{}", { status: 400 })],
          ["exa", new Response("<html>", { status: 200 })],
          ["exa", Response.json({ results: "none" })],
          // Brave answers an unknown key with 422, as it does a query it won't take.
          [
            "brave",
            Response.json(
              { type: "ErrorResponse", error: { code: "SUBSCRIPTION_TOKEN_INVALID", status: 422 } },
              { status: 422 },
            ),
          ],
          [
            "brave",
            Response.json(
              { type: "ErrorResponse", error: { code: "VALIDATION", status: 422 } },
              { status: 422 },
            ),
          ],
          ["brave", new Response("{}", { status: 403 })],
          ["brave", new Response("{}", { status: 429 })],
          ["searxng", new Response("Forbidden", { status: 403 })],
          ["searxng", new Response("Too Many Requests", { status: 429 })],
          ["searxng", new Response("<html>", { status: 200 })],
        ] as const,
        ([service, answer]) =>
          Effect.gen(function* () {
            const { searcher } = yield* standIn(service, () => answer);
            const failed = yield* Effect.flip(searcher.search("rio", 5));

            return `${service} ${failed.reason}: ${failed.detail}`;
          }),
      );

      const limited =
        "limited: The search service is rate-limited or out of credit. Wait before searching again, or answer from what you have.";

      const unavailable =
        "unavailable: The search service didn't answer. Try once more, then answer without it.";

      assert.deepStrictEqual(told, [
        "exa refused: The search service refused goodbots' key. Tell the user to check EXA_API_KEY.",
        "exa refused: The search service refused goodbots' key. Tell the user to check EXA_API_KEY.",
        `exa ${limited}`,
        `exa ${limited}`,
        `exa ${unavailable}`,
        `exa ${unavailable}`,
        `exa ${unavailable}`,
        `exa ${unavailable}`,
        "brave refused: The search service refused goodbots' key. Tell the user to check BRAVE_API_KEY.",
        `brave ${unavailable}`,
        "brave refused: The search service refused goodbots' key. Tell the user to check BRAVE_API_KEY.",
        `brave ${limited}`,
        "searxng refused: SearXNG refused goodbots. Tell the user to add json to search.formats in its settings.yml, and to check SEARXNG_URL.",
        `searxng ${limited}`,
        `searxng ${unavailable}`,
      ]);
    }).pipe(Effect.scoped),
);

it.live(
  "searches with Brave: asks for plain text, and reads each result's title, address, day and extract",
  () =>
    Effect.gen(function* () {
      const { asked, searcher } = yield* standIn("brave", () =>
        Response.json({
          type: "search",
          query: { original: "rio flights", more_results_available: true },
          web: {
            type: "search",
            results: [
              {
                title: "Flights to Rio",
                url: "https://flights.example/rio",
                description: "Direct from Lisbon, daily.",
                page_age: "2026-11-02T08:30:00",
                age: "3 weeks ago",
                extra_snippets: ["From 480 EUR."],
              },
              { title: "Fares", url: "https://fares.example/gig" },
            ],
          },
        }),
      );

      const empty = yield* standIn("brave", () => Response.json({ type: "search" }));

      const hits = yield* searcher.search("rio flights & hotels", 3);
      const none = yield* empty.searcher.search("zzz", 3);

      assert.strictEqual(searcher.name, "Brave");
      assert.deepStrictEqual(asked, [
        [
          "GET",
          "/res/v1/web/search?q=rio+flights+%26+hotels&count=3&text_decorations=false",
          "placeholder-not-a-key",
          "",
        ],
      ]);
      assert.deepStrictEqual<ReadonlyArray<unknown>>(hits, [
        {
          title: "Flights to Rio",
          url: "https://flights.example/rio",
          snippet: "Direct from Lisbon, daily.",
          published: "2026-11-02",
        },
        { title: "Fares", url: "https://fares.example/gig", snippet: "" },
      ]);
      assert.deepStrictEqual(none, []);
    }).pipe(Effect.scoped),
);

it.live(
  "searches with SearXNG under its path: asks for JSON, keeps as many results as asked for, and leaves out one with no address",
  () =>
    Effect.gen(function* () {
      const { asked, searcher } = yield* standIn("searxng", () =>
        Response.json({
          query: "rio flights",
          results: [
            { url: null, title: "No address", content: "" },
            {
              url: "https://flights.example/rio",
              title: "Flights to Rio",
              content: "Direct from Lisbon, daily.",
              publishedDate: "2026-11-02T08:30:00",
              engine: "duckduckgo",
              score: 1.5,
            },
            { url: "https://fares.example/gig", title: "", content: "Fares.", publishedDate: null },
            { url: "https://fares.example/third", title: "Third", content: "" },
          ],
          unresponsive_engines: [["google", "CAPTCHA"]],
        }),
      );

      const hits = yield* searcher.search("rio flights", 2);

      assert.strictEqual(searcher.name, "SearXNG");
      assert.deepStrictEqual(asked, [
        ["GET", "/searxng/search?q=rio+flights&format=json", null, ""],
      ]);
      assert.deepStrictEqual<ReadonlyArray<unknown>>(hits, [
        {
          title: "Flights to Rio",
          url: "https://flights.example/rio",
          snippet: "Direct from Lisbon, daily.",
          published: "2026-11-02",
        },
        { title: "https://fares.example/gig", url: "https://fares.example/gig", snippet: "Fares." },
      ]);
    }).pipe(Effect.scoped),
);

it.effect(
  "searches with the first service set, Exa then Brave then SearXNG, and with none when nothing is set or offline",
  () =>
    Effect.gen(function* () {
      const key = "placeholder-not-a-key";
      const searxng = "http://127.0.0.1:8888";

      const names = yield* Effect.forEach(
        [
          { EXA_API_KEY: key },
          { BRAVE_API_KEY: key },
          { SEARXNG_URL: searxng },
          { EXA_API_KEY: key, BRAVE_API_KEY: key },
          { EXA_API_KEY: key, SEARXNG_URL: searxng },
          { BRAVE_API_KEY: key, SEARXNG_URL: searxng },
          {},
          { EXA_API_KEY: "", BRAVE_API_KEY: "", SEARXNG_URL: "" },
          {
            EXA_API_KEY: key,
            BRAVE_API_KEY: key,
            SEARXNG_URL: searxng,
            GOODBOTS_OFFLINE: "http://127.0.0.1:4390/v1",
          },
        ],
        (settings) =>
          Web.Service.pipe(
            Effect.map(({ searcher }) =>
              Option.match(searcher, { onNone: () => "none", onSome: ({ name }) => name }),
            ),
            Effect.provide(
              HttpWeb.layer.pipe(
                Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(settings))),
              ),
            ),
          ),
      );

      assert.deepStrictEqual(names, [
        "Exa",
        "Brave",
        "SearXNG",
        "Exa",
        "Exa",
        "Brave",
        "none",
        "none",
        "none",
      ]);
    }),
);

it.effect("stops goodbots on a SEARXNG_URL that isn't an http or https address", () =>
  Effect.gen(function* () {
    const stopped = yield* Effect.forEach(
      ["my searxng", "localhost:8888", "file:///srv/searxng"],
      (address) =>
        Web.Service.pipe(
          Effect.provide(
            HttpWeb.layer.pipe(
              Layer.provide(
                ConfigProvider.layer(ConfigProvider.fromUnknown({ SEARXNG_URL: address })),
              ),
            ),
          ),
          Effect.exit,
          Effect.map(Exit.hasDies),
        ),
    );

    assert.deepStrictEqual(stopped, [true, true, true]);
  }),
);
