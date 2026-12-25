import type { WebReach } from "@goodbots/domain/connection";
import { Disconnected } from "@goodbots/domain/connection";
import { OutsideText } from "@goodbots/core/outside-text";
import { SecretText } from "@goodbots/core/secret-text";
import type { Dial } from "@goodbots/net/dial";
import { Effect, Option, Predicate, Record, Redacted, Schema } from "effect";
import type { McpClientError } from "effect/ai";
import { McpClient } from "effect/ai";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Reaching } from "./reaching.ts";

/** Whether `token` can't be sent: a header holds no space or line break. */
export const isMalformed = (token: Redacted.Redacted) => !/^[!-~]+$/.test(Redacted.value(token));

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

/**
 * How goodbots speaks with a server on the web, yours or anyone's, with the token of its line. A failure with a
 * `Disconnected` in it, other than `Moved` and `BadAnswer`, came before the request went out; any other may have come after.
 */
export const make = Effect.fnUntraced(function* (
  { url, signsIn }: WebReach,
  secrets: SecretText.Secrets,
) {
  const reaching = yield* Reaching.make({ privateOk: true });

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

  const send = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.mapError(reaching(signed(request)), (why) =>
      Predicate.isTagged(why, "Moved")
        ? Disconnected.cases.Moved.make({
            to: OutsideText.repeated(SecretText.hidden(why.to, secrets, { isCut: false })).slice(
              0,
              300,
            ),
          })
        : why,
    );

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
