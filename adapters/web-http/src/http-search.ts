import { Search } from "@goodbots/core/search";
import { Config, Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "effect/http";
import { Brave } from "./brave.ts";
import { ExaFree } from "./exa-free.ts";
import { Exa } from "./exa.ts";
import { SearXng } from "./searxng.ts";

/** The search this install runs with, and what the log says of it at the start. */
const chosen = Effect.gen(function* () {
  // An empty setting reads as unset.
  const offline = yield* Config.option(Config.String("GOODBOTS_OFFLINE"));

  if (Option.isSome(offline)) {
    return { said: "off (goodbots is running offline)", layer: Search.off };
  }

  const exaKey = yield* Config.option(Config.Redacted("EXA_API_KEY"));
  const braveKey = yield* Config.option(Config.Redacted("BRAVE_API_KEY"));
  const searxng = yield* Config.option(Config.URL("SEARXNG_URL")).pipe(Effect.orDie);

  // `localhost:8888` parses as an address whose scheme is `localhost:`.
  if (Option.isSome(searxng) && !/^https?:$/.test(searxng.value.protocol)) {
    return yield* Effect.die(
      "SEARXNG_URL must be an http or https address, such as http://localhost:8888.",
    );
  }

  if (Option.isSome(exaKey)) {
    return { said: "Exa", layer: Exa.layer(exaKey.value) };
  }

  if (Option.isSome(braveKey)) {
    return { said: "Brave", layer: Brave.layer(braveKey.value) };
  }

  if (Option.isSome(searxng)) {
    const { origin, pathname } = searxng.value;

    // Without what the address may carry besides: a user name, a password.
    return { said: `SearXNG at ${origin}${pathname}`, layer: SearXng.layer(searxng.value) };
  }

  return { said: ExaFree.name, layer: ExaFree.layer() };
});

/**
 * The search service of this install. Agents search with the first of these that is set:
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
 * With `GOODBOTS_OFFLINE` set, as `bun run dev:offline` sets it, there is no search, whatever is set: nothing leaves
 * the machine.
 *
 * Which it is, the log says at the start: an agent without search says only that it has none.
 */
export const layerConfig = Layer.unwrap(
  Effect.map(
    Effect.tap(chosen, ({ said }) => Effect.logInfo(`Web search: ${said}`)),
    ({ layer }) => layer,
  ),
).pipe(Layer.provide(FetchHttpClient.layer));

export * as HttpSearch from "./http-search.ts";
