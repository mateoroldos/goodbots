import { Array, Config, Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

export interface Options {
  /** The origins a browser may call from, such as `http://127.0.0.1:4321`. Their hosts are the only Host headers served. */
  readonly origins: ReadonlyArray<string>;
}

/**
 * Answers 403 unless Host names this server and Origin, when a browser sends one, is allowed.
 * Host stops DNS rebinding; Origin stops another site's page from writing through your browser.
 */
export const layer = (options: Options) => {
  const hosts = new Set(Array.map(options.origins, (origin) => new URL(origin).host));
  const origins = new Set(options.origins);

  return HttpRouter.middleware(
    (app) =>
      Effect.flatMap(HttpServerRequest.HttpServerRequest, ({ headers }) => {
        const { host, origin } = headers;

        const allowed =
          host !== undefined && hosts.has(host) && (origin === undefined || origins.has(origin));

        return allowed ? app : Effect.succeed(HttpServerResponse.empty({ status: 403 }));
      }),
    { global: true },
  );
};

/** `layer`, with its options read from config. */
export const layerConfig = (options: Config.Wrap<Options>) =>
  Layer.unwrap(
    Effect.gen(function* () {
      return layer(yield* Config.unwrap(options));
    }),
  );

export * as OriginGuard from "./origin-guard.ts";
