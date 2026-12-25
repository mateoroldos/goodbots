import { Web } from "@goodbots/core/web";
import { FetchFailed } from "@goodbots/domain/web";
import { Addresses } from "@goodbots/net/addresses";
import { Dial } from "@goodbots/net/dial";
import { Array, Config, Duration, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Converter } from "./converter.ts";
import { Guarded } from "./guarded.ts";
import { Read } from "./read.ts";

/**
 * The file of the worker that converts pages: its source beside this file, or `conversion-worker.js` beside the built
 * code, where the server's build puts it (`apps/web/vite.config.ts`).
 */
const workerFile = new URL(
  import.meta.url.endsWith(".ts") ? "./conversion-worker.ts" : "./conversion-worker.js",
  import.meta.url,
);

/** The web's pages over HTTP. */
export const layerWith = ({
  resolve = Dial.systemResolve,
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
  /** For reading pages, as `Guarded.make` takes them. */
  readonly resolve?: Dial.Resolve;
  readonly connect?: Dial.Connect | undefined;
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

      return Web.Service.of({
        fetch: (url, follows) =>
          offline
            ? Effect.fail(
                new FetchFailed({
                  url,
                  reason: "unreachable",
                  detail: "goodbots is running offline, so it reads no page.",
                }),
              )
            : Effect.flatMap(guarded(url, follows), (fetched) => Read.page(fetched, url, convert)),
      });
    }),
  );

/**
 * The web's pages as goodbots reads them.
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
 * With `GOODBOTS_OFFLINE` set, as `bun run dev:offline` sets it, no page is read, whatever is set: nothing leaves
 * the machine.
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

    return layerWith({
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
