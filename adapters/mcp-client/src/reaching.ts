import { AddressNotPublic, AddressUnknown, Disconnected } from "@goodbots/domain/connection";
import { Addresses } from "@goodbots/net/addresses";
import { Dial } from "@goodbots/net/dial";
import { Array, Config, Effect, identity, Option, String } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { directFetch } from "./direct-fetch.ts";

/** Refuses `url` unless it has https and each address its name leads to now is on the web. */
export const checkPublic = Effect.fnUntraced(function* (url: string) {
  const to = new URL(url);

  if (to.protocol !== "https:") {
    return yield* new AddressNotPublic();
  }

  yield* Dial.checked({ resolve: Dial.systemResolve, privateOk: false }, to).pipe(
    Effect.catchTags({
      "Dial.Blocked": () => Effect.fail(new AddressNotPublic()),
      "Dial.NoSuchHost": () => Effect.fail(new AddressUnknown()),
    }),
  );
});

/**
 * Sends each request once, to an address that was checked: the web's, or yours too where `privateOk`, but never cloud
 * metadata, and without TLS only to your own machine or network. It follows no redirect. A failure other than `Moved`,
 * `BadAnswer` and `Dial.Unreached` came before the request went out.
 */
export const make = Effect.fnUntraced(function* ({ privateOk }: { readonly privateOk: boolean }) {
  const isBehindProxy = yield* Config.String("HTTPS_PROXY").pipe(
    Config.orElse(() => Config.String("https_proxy")),
    Config.option,
    Effect.map(Option.exists(String.isNonEmpty)),
    Effect.orDie,
  );

  const options: Dial.Options = {
    client: yield* HttpClient.HttpClient,
    resolve: Dial.systemResolve,
    privateOk,
  };

  return Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
    const url = new URL(request.url);

    const addresses = yield* Dial.checked(options, url).pipe(
      Effect.catchTags({
        "Dial.Blocked": ({ note }) => Effect.fail(Disconnected.cases.Blocked.make({ note })),
        "Dial.NoSuchHost": () => Effect.fail(Disconnected.cases.NoAnswer.make({})),
      }),
    );

    const isPublic = Array.some(addresses, (address) =>
      Option.isNone(Addresses.refusal(address, false, Addresses.own())),
    );

    if (url.protocol === "http:" && isPublic) {
      return yield* Effect.fail(Disconnected.cases.NeedsHttps.make({}));
    }

    // Tried before anything is sent, and only the first that accepts gets the request: a call must never go twice. A
    // proxy connects to the server itself, so behind one the first is taken as it is.
    const address = yield* Effect.firstSuccessOf(
      Array.map(addresses, (address) =>
        url.protocol === "https:" && isBehindProxy
          ? Effect.succeed(address)
          : Effect.as(Dial.reached(options, url, address), address),
      ),
    ).pipe(Effect.mapError(() => Disconnected.cases.NoAnswer.make({})));

    const plain = HttpClientRequest.setHeader(request, "accept-encoding", "identity");

    const response = yield* Dial.send(options, url, address, plain).pipe(
      url.protocol === "http:"
        ? Effect.provideService(FetchHttpClient.Fetch, directFetch)
        : identity,
    );

    const location = response.headers["location"];

    if (response.status >= 300 && response.status < 400 && location !== undefined) {
      const to = URL.parse(location, url.href);

      return yield* Effect.fail(
        to === null
          ? Disconnected.cases.BadAnswer.make({ status: response.status })
          : Disconnected.cases.Moved.make({ to: to.href }),
      );
    }

    return response;
  });
});

export * as Reaching from "./reaching.ts";
