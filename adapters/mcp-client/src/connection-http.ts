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
import type { SavedSignIns } from "./saved-sign-ins.ts";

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
 * `Disconnected` in it, other than `Moved` and `BadAnswer`, means that the server ran nothing; after any other it may have.
 */
export const make = Effect.fnUntraced(function* (
  { url, signsIn }: WebReach,
  secrets: SecretText.Secrets,
  signIn: SavedSignIns.Tokens,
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

  /** What is wrong when the server refuses the token of its line. */
  const refusal = Predicate.isTagged(signsIn, "Token")
    ? Option.some(Disconnected.cases.NeedsSecret.make({ name: signsIn.name, why: "refused" }))
    : Option.none();

  let used = Option.none<Redacted.Redacted>();

  /** The secrets the server may repeat: those of its line, and the token of your sign-in it got last. */
  const known = (): SecretText.Secrets =>
    Option.match(used, {
      onNone: () => secrets,
      onSome: (token) => ({ "your sign-in": token, ...secrets }),
    });

  const sent = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
    const sendWith = (token: Redacted.Redacted) => {
      used = Option.some(token);

      return reaching(HttpClientRequest.bearerToken(request, Redacted.value(token)));
    };

    if (Option.isSome(refusal)) {
      const response = yield* Option.match(token, {
        onNone: () => reaching(request),
        onSome: sendWith,
      });

      return [401, 403].includes(response.status) ? yield* Effect.fail(refusal.value) : response;
    }

    const access = yield* signIn.now;

    // Gmail lists its tools to anyone, so its answer wouldn't say that you have to sign in.
    if (Option.isNone(access) && Predicate.isTagged(signsIn, "Client")) {
      return yield* Effect.fail(Disconnected.cases.NeedsSignIn.make({ why: "never" }));
    }

    const response = yield* Option.match(access, {
      onNone: () => reaching(request),
      onSome: sendWith,
    });

    // To a sign-in a 403 says that you may not, and signing in again changes nothing.
    if (response.status !== 401) {
      return response;
    }

    if (Option.isNone(access)) {
      return yield* Effect.fail(Disconnected.cases.NeedsSignIn.make({ why: "never" }));
    }

    // Refused before it ran anything, so it may go once more.
    const again = yield* sendWith(yield* signIn.after(access.value));

    return again.status === 401
      ? yield* Effect.fail(Disconnected.cases.NeedsSignIn.make({ why: "ended" }))
      : again;
  });

  const send = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.mapError(sent(request), (why) =>
      Predicate.isTagged(why, "Moved")
        ? Disconnected.cases.Moved.make({
            to: OutsideText.repeated(SecretText.hidden(why.to, known(), { isCut: false })).slice(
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
    known,
    whyGone: Effect.succeed(Disconnected.cases.NoAnswer.make({})),
    /** Each request is a connection of its own, so there is none to lose. */
    gone: Effect.never,
  };
});

export * as ConnectionHttp from "./connection-http.ts";
