import type { WebReach } from "@goodbots/domain/connection";
import { AddressNotPublic, AddressUnknown, Disconnected } from "@goodbots/domain/connection";
import { OutsideText } from "@goodbots/core/outside-text";
import { SecretText } from "@goodbots/core/secret-text";
import { Addresses } from "@goodbots/net/addresses";
import { Dial } from "@goodbots/net/dial";
import {
  Array,
  Config,
  Effect,
  identity,
  Option,
  Predicate,
  Record,
  Redacted,
  Schema,
  String,
} from "effect";
import type { McpClientError } from "effect/ai";
import { McpClient } from "effect/ai";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import { directFetch } from "./direct-fetch.ts";

/** Whether `token` can't be sent: a header holds no space or line break. */
const isMalformed = (token: Redacted.Redacted) => !/^[!-~]+$/.test(Redacted.value(token));

const decodeMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ method: Schema.optionalKey(Schema.String) })),
);

/** Whether `request` answers one of the server's own, which it can send while it runs a call. */
const isReply = ({ body }: HttpClientRequest.HttpClientRequest) =>
  Predicate.isTagged(body, "Uint8Array") &&
  Option.exists(
    decodeMessage(new TextDecoder().decode(body.body)),
    ({ method }) => method === undefined,
  );

const broken =
  (request: HttpClientRequest.HttpClientRequest) => (cause: Disconnected | Dial.Unreached) =>
    new HttpClientError.HttpClientError({
      reason: new HttpClientError.TransportError({ request, cause }),
    });

const accepted = (request: HttpClientRequest.HttpClientRequest) =>
  HttpClientResponse.fromWeb(request, new Response(null, { status: 202 }));

const isBroken = Schema.is(Schema.Struct({ reason: Schema.Struct({ cause: Disconnected }) }));

/** The trouble in `cause`, a failure of the client `make` gives, if it has one. */
export const reasonIn = (cause: McpClientError.TransportError["cause"]) =>
  isBroken(cause) ? Option.some(cause.reason.cause) : Option.none();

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
 * How goodbots speaks with a server on the web. Each request goes once, to an address that was checked: yours or the web's,
 * but never cloud metadata, and without TLS only to your own machine or network. A failure with a `Disconnected` in it, other
 * than `Moved`, came before the request went out; any other may have come after.
 */
export const make = Effect.fnUntraced(function* (
  { url, signsIn }: WebReach,
  secrets: SecretText.Secrets,
) {
  const isBehindProxy = yield* Config.String("HTTPS_PROXY").pipe(
    Config.orElse(() => Config.String("https_proxy")),
    Config.option,
    Effect.map(Option.exists(String.isNonEmpty)),
    Effect.orDie,
  );

  const options: Dial.Options = {
    client: yield* HttpClient.HttpClient,
    resolve: Dial.systemResolve,
    privateOk: true,
  };

  const token = Predicate.isTagged(signsIn, "Token")
    ? Record.get(secrets, signsIn.name)
    : Option.none();

  if (Predicate.isTagged(signsIn, "Token") && Option.exists(token, isMalformed)) {
    return yield* Effect.fail(
      Disconnected.cases.NeedsSecret.make({ name: signsIn.name, why: "malformed" }),
    );
  }

  /** `request` with the token of the connection's line. */
  const signed = (request: HttpClientRequest.HttpClientRequest) =>
    Option.match(token, {
      onNone: () => request,
      onSome: (token) => HttpClientRequest.bearerToken(request, Redacted.value(token)),
    });

  const send = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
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

    const ready = signed(HttpClientRequest.setHeader(request, "accept-encoding", "identity"));

    const response = yield* Dial.send(options, url, address, ready).pipe(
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
          : Disconnected.cases.Moved.make({
              to: OutsideText.repeated(SecretText.hidden(to.href, secrets, { isCut: false })).slice(
                0,
                300,
              ),
            }),
      );
    }

    return response;
  });

  const client = HttpClient.makeWith<never, never, HttpClientError.HttpClientError, never>(
    Effect.flatMap((request) => {
      const answer = Effect.mapError(send(request), broken(request));

      // McpClient would take the failure of a reply for the failure of the call it came in, which may have run.
      return isReply(request)
        ? Effect.orElseSucceed(answer, () => accepted(request)).pipe(
            Effect.map((response) => (response.status === 202 ? response : accepted(request))),
          )
        : answer;
    }),
    Effect.succeed,
  );

  return {
    transport: (protocol: McpClient.Transport["protocol"]) =>
      McpClient.http({ url, protocol }).pipe(Effect.provideService(HttpClient.HttpClient, client)),
    whyGone: Effect.succeed(Disconnected.cases.NoAnswer.make({})),
    /** Each request is a connection of its own, so there is none to lose. */
    gone: Effect.never,
  };
});

export * as ConnectionHttp from "./connection-http.ts";
