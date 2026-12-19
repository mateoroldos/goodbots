import { Web } from "@goodbots/core/web";
import type { Redacted } from "effect";
import { Config, Effect, Layer, Option } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Exa } from "./exa.ts";

/** The web over HTTP, with Exa's search when `exaKey` is given, asked at `exaUrl`. */
export const layerWith = ({
  exaKey,
  exaUrl = "https://api.exa.ai",
}: {
  readonly exaKey: Option.Option<Redacted.Redacted>;
  readonly exaUrl?: string;
}) =>
  Layer.effect(
    Web.Service,
    Effect.map(HttpClient.HttpClient, (client) =>
      Web.Service.of({ searcher: Option.map(exaKey, (key) => Exa.searcher(client, key, exaUrl)) }),
    ),
  );

/**
 * The web as goodbots reads it. With `EXA_API_KEY` set, agents can search with Exa; without it, WebSearch isn't
 * offered. With `GOODBOTS_OFFLINE` set, as `bun run dev:offline` sets it, there is no search whatever the key: nothing
 * leaves the machine.
 */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const key = yield* Config.option(Config.Redacted("EXA_API_KEY"));
    const offline = yield* Config.option(Config.String("GOODBOTS_OFFLINE"));

    // An empty setting reads as unset, for the key too.
    return layerWith({ exaKey: Option.filter(key, () => Option.isNone(offline)) });
  }),
).pipe(Layer.provide(FetchHttpClient.layer));

export * as HttpWeb from "./http-web.ts";
