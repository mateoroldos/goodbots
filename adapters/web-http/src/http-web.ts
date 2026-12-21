import { Web } from "@goodbots/core/web";
import type { Redacted } from "effect";
import { FetchFailed } from "@goodbots/domain/web";
import { Config, Effect, Layer, Option } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Brave } from "./brave.ts";
import { Exa } from "./exa.ts";
import { Guarded } from "./guarded.ts";
import { Read } from "./read.ts";
import { SearXng } from "./searxng.ts";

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
  resolve = Guarded.systemResolve,
  privateOk = false,
  offline = false,
  networks,
  ca,
}: {
  readonly exaKey?: Option.Option<Redacted.Redacted>;
  readonly exaUrl?: string;
  readonly braveKey?: Option.Option<Redacted.Redacted>;
  readonly braveUrl?: string;
  readonly searxng?: Option.Option<URL>;
  /** For reading pages, as `Guarded.make` takes them. */
  readonly resolve?: Guarded.Resolve;
  readonly privateOk?: boolean;
  readonly networks?: ReadonlyArray<string>;
  readonly ca?: string;
  /** Nothing leaves the machine: every page is unreachable. */
  readonly offline?: boolean;
}) =>
  Layer.effect(
    Web.Service,
    Effect.map(HttpClient.HttpClient, (client) => {
      const guarded = Guarded.make({ client, resolve, privateOk, networks, ca });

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
            : Effect.flatMap(guarded(url), (fetched) => Read.page(fetched, url)),
        searcher: Option.map(exaKey, (key) => Exa.searcher(client, key, exaUrl)).pipe(
          Option.orElse(() => Option.map(braveKey, (key) => Brave.searcher(client, key, braveUrl))),
          Option.orElse(() => Option.map(searxng, (address) => SearXng.searcher(client, address))),
        ),
      });
    }),
  );

/**
 * The web as goodbots reads it. Agents search with the first of these that is set, and without one WebSearch isn't
 * offered:
 *
 * - `EXA_API_KEY`: Exa.
 * - `BRAVE_API_KEY`: Brave.
 * - `SEARXNG_URL`: your own SearXNG, such as `http://localhost:8888`, with `json` among `search.formats` in its
 *   `settings.yml`. A value that isn't an address stops goodbots.
 *
 * To search with Brave while Exa's key is set, unset Exa's.
 *
 * It reads pages from the public web only. `GOODBOTS_WEB_PRIVATE=allow` opens your own network and machine too, for a
 * wiki on your LAN; cloud metadata addresses stay closed. Any other value stops goodbots. `HTTP_PROXY`, when set, is
 * used.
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

    const exaKey = yield* Config.option(Config.Redacted("EXA_API_KEY"));
    const braveKey = yield* Config.option(Config.Redacted("BRAVE_API_KEY"));
    const searxng = yield* Config.option(Config.URL("SEARXNG_URL")).pipe(Effect.orDie);

    // `localhost:8888` parses as an address whose scheme is `localhost:`.
    if (Option.isSome(searxng) && !/^https?:$/.test(searxng.value.protocol)) {
      return yield* Effect.die(
        "SEARXNG_URL must be an http or https address, such as http://localhost:8888.",
      );
    }

    return layerWith({ exaKey, braveKey, searxng, privateOk: Option.isSome(privately) });
  }),
).pipe(Layer.provide(FetchHttpClient.layer));

export * as HttpWeb from "./http-web.ts";
