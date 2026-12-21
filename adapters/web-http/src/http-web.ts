import { Web } from "@goodbots/core/web";
import type { Redacted } from "effect";
import { FetchFailed } from "@goodbots/domain/web";
import { Array, Config, Duration, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Addresses } from "./addresses.ts";
import { Brave } from "./brave.ts";
import { Converter } from "./converter.ts";
import { ExaFree } from "./exa-free.ts";
import { Exa } from "./exa.ts";
import { Guarded } from "./guarded.ts";
import { Read } from "./read.ts";
import { SearXng } from "./searxng.ts";

/**
 * The file of the worker that converts pages: its source beside this file, or `conversion-worker.js` beside the built
 * code, where the server's build puts it (`apps/web/vite.config.ts`).
 */
const workerFile = new URL(
  import.meta.url.endsWith(".ts") ? "./conversion-worker.ts" : "./conversion-worker.js",
  import.meta.url,
);

/**
 * The web over HTTP, searched with the first service given: Exa with `exaKey`, else Brave with `braveKey`, else the
 * SearXNG at `searxng`. Exa and Brave are asked at `exaUrl` and `braveUrl`.
 */
export const layerWith = ({
  exaKey = Option.none(),
  exaUrl = "https://api.exa.ai",
  braveKey = Option.none(),
  braveUrl = "https://api.search.brave.com",
  searxng = Option.none(),
  free = Option.none(),
  resolve = Guarded.systemResolve,
  connect,
  privateOk = false,
  offline = false,
  networks,
  refused,
  ca,
  spawn = () => new Worker(workerFile),
  convertLimit,
  convertMegabytes,
}: {
  readonly exaKey?: Option.Option<Redacted.Redacted>;
  readonly exaUrl?: string;
  readonly braveKey?: Option.Option<Redacted.Redacted>;
  readonly braveUrl?: string;
  readonly searxng?: Option.Option<URL>;
  /** The address of Exa's search without a key, which is searched with when no service above is given. */
  readonly free?: Option.Option<string>;
  /** For reading pages, as `Guarded.make` takes them. */
  readonly resolve?: Guarded.Resolve;
  readonly connect?: Guarded.Connect | undefined;
  readonly privateOk?: boolean;
  readonly networks?: ReadonlyArray<string>;
  readonly refused?: ReadonlyArray<string>;
  readonly ca?: string;
  /** Nothing leaves the machine: every page is unreachable. */
  readonly offline?: boolean;
  /** Starts the worker that converts pages. */
  readonly spawn?: () => Worker;
  /** How long one page may take to convert: 5 seconds unless given. */
  readonly convertLimit?: Duration.Input | undefined;
  /** How much memory one page may take to convert: 512 MB unless given. */
  readonly convertMegabytes?: number | undefined;
}) =>
  Layer.effect(
    Web.Service,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const guarded = Guarded.make({ client, resolve, connect, privateOk, networks, refused, ca });

      // Offline reads no page, so it starts no worker.
      const convert: Converter.Convert = offline
        ? () => Effect.fail("broken")
        : yield* Converter.make(spawn, { limit: convertLimit, megabytes: convertMegabytes });

      const searcher = Option.map(exaKey, (key) => Exa.searcher(client, key, exaUrl)).pipe(
        Option.orElse(() => Option.map(braveKey, (key) => Brave.searcher(client, key, braveUrl))),
        Option.orElse(() => Option.map(searxng, (address) => SearXng.searcher(client, address))),
        Option.orElse(() => Option.map(free, (address) => ExaFree.searcher(client, address))),
      );

      // Said at the start: an agent without search says only that it has none.
      yield* Effect.logInfo(
        `Web search: ${Option.match(searcher, {
          onNone: () => (offline ? "off (goodbots is running offline)" : "off"),
          onSome: ({ name }) =>
            Option.match(
              Option.filter(searxng, () => name === "SearXNG"),
              {
                onNone: () => name,
                // Without what the address may carry besides: a user name, a password.
                onSome: ({ origin, pathname }) => `${name} at ${origin}${pathname}`,
              },
            ),
        })}`,
      );

      return Web.Service.of({
        fetch: (url) =>
          offline
            ? Effect.fail(
                new FetchFailed({
                  url,
                  reason: "unreachable",
                  detail: "goodbots is running offline, so it reads no page.",
                }),
              )
            : Effect.flatMap(guarded(url), (fetched) => Read.page(fetched, url, convert)),
        searcher,
      });
    }),
  );

/**
 * The web as goodbots reads it. Agents search with the first of these that is set:
 *
 * - `EXA_API_KEY`: Exa.
 * - `BRAVE_API_KEY`: Brave.
 * - `SEARXNG_URL`: your own SearXNG, such as `http://localhost:8888`, with `json` among `search.formats` in its
 *   `settings.yml`. A value that isn't an address stops goodbots.
 *
 * To search with Brave while Exa's key is set, unset Exa's.
 *
 * With none set they search with Exa all the same, without a key: Exa answers a limited number of searches a day for
 * each address that asks. To turn search off, write `WebSearch: never` under `rules:` in `goodbots.yaml`.
 *
 * It reads pages from the public web only. `GOODBOTS_WEB_PRIVATE=allow` opens your own network and machine too, for a
 * wiki on your LAN; cloud metadata addresses stay closed. Any other value stops goodbots. `HTTP_PROXY` or
 * `HTTPS_PROXY`, when set, is used.
 *
 * `GOODBOTS_WEB_REFUSE` lists more addresses and networks it never reads, such as `203.0.113.7,203.0.113.0/24`,
 * whatever `GOODBOTS_WEB_PRIVATE` says. goodbots already refuses the networks of its own interfaces; in a container
 * those aren't the host's, so the Docker image will fill this with the host's address. An entry that is neither an
 * address nor a network is skipped with a warning.
 *
 * Turning a page into text may take `GOODBOTS_WEB_CONVERT_SECONDS`, 5 unless set, and
 * `GOODBOTS_WEB_CONVERT_MEMORY_MB` of memory, 512 unless set: past either, the page isn't read. A value that isn't a
 * whole number above zero stops goodbots.
 *
 * With `GOODBOTS_OFFLINE` set, as `bun run dev:offline` sets it, there is no search and no page is read, whatever is
 * set: nothing leaves the machine.
 */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    // An empty setting reads as unset.
    const offline = yield* Config.option(Config.String("GOODBOTS_OFFLINE"));

    if (Option.isSome(offline)) {
      return layerWith({ offline: true });
    }

    const privately = yield* Config.option(Config.Literal("allow", "GOODBOTS_WEB_PRIVATE")).pipe(
      Effect.orDie,
    );

    const refuse = Addresses.listed(
      Option.getOrElse(yield* Config.option(Config.String("GOODBOTS_WEB_REFUSE")), () => ""),
    );

    yield* Effect.forEach(refuse.skipped, (entry) =>
      Effect.logWarning(
        `Skipping ${JSON.stringify(entry)} in GOODBOTS_WEB_REFUSE: it is neither an address nor a network.`,
      ),
    );

    const positive = Schema.Int.check(Schema.isGreaterThan(0));

    const seconds = yield* Config.schema(positive, "GOODBOTS_WEB_CONVERT_SECONDS").pipe(
      Config.withDefault(5),
      Effect.orDie,
    );

    const megabytes = yield* Config.schema(positive, "GOODBOTS_WEB_CONVERT_MEMORY_MB").pipe(
      Config.withDefault(512),
      Effect.orDie,
    );

    const proxies = yield* Effect.forEach(
      ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy"],
      (name) => Config.option(Config.String(name)),
    );

    const exaKey = yield* Config.option(Config.Redacted("EXA_API_KEY"));
    const braveKey = yield* Config.option(Config.Redacted("BRAVE_API_KEY"));
    const searxng = yield* Config.option(Config.URL("SEARXNG_URL")).pipe(Effect.orDie);

    // `localhost:8888` parses as an address whose scheme is `localhost:`.
    if (Option.isSome(searxng) && !/^https?:$/.test(searxng.value.protocol)) {
      return yield* Effect.die(
        "SEARXNG_URL must be an http or https address, such as http://localhost:8888.",
      );
    }

    return layerWith({
      exaKey,
      braveKey,
      searxng,
      free: Option.some(ExaFree.address),
      privateOk: Option.isSome(privately),
      refused: refuse.networks,
      // A proxy connects to the site, so goodbots doesn't try the connection itself first.
      connect: Array.some(proxies, Option.isSome) ? () => Effect.void : undefined,
      convertLimit: Duration.seconds(seconds),
      convertMegabytes: megabytes,
    });
  }),
).pipe(Layer.provide(FetchHttpClient.layer));

export * as HttpWeb from "./http-web.ts";
