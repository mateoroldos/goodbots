import { OutsideText } from "@goodbots/core/outside-text";
import { Disconnected } from "@goodbots/domain/connection";
import { NoSignIn, SignInRefused } from "@goodbots/domain/sign-in";
import { Addresses } from "@goodbots/net/addresses";
import type { Duration } from "effect";
import { Effect, Option, Predicate, Schema, Stream } from "effect";
import type { HttpClientResponse } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { Reaching } from "./reaching.ts";

/** The most bytes read of one answer. */
const most = 256 * 1024;

export const refused = (why: NoSignIn) => new SignInRefused({ why });

/** `what` ends "goodbots can't sign you in there: …". It may hold a stranger's words. */
export const unsuitable = (what: string) =>
  refused(NoSignIn.cases.Unsuitable.make({ what: OutsideText.repeated(what).slice(0, 300) }));

/** The host of `url`, for a sentence. Of a long one only the end, which says whose it is: the rest can be a stranger's words. */
export const hostOf = ({ host }: URL) => (host.length > 60 ? `…${host.slice(-60)}` : host);

/** Whether the host of `url` is this machine or your own network by its very name, whatever it resolves to. */
const isOwn = (url: URL) => {
  const host = url.hostname.replaceAll(/^\[|\]$/g, "");

  return Option.isSome(
    Addresses.isAddress(host)
      ? Addresses.refusal(host, false, Addresses.own())
      : Addresses.nameRefusal(host, false),
  );
};

/** The status of `response`, and what it holds when `schema` reads it `within` a time. */
const read = <A, I>(
  response: HttpClientResponse.HttpClientResponse,
  schema: Schema.Codec<A, I>,
  within: Duration.Input,
) =>
  Stream.limitBytes(response.stream, most, () => Stream.empty).pipe(
    Stream.decodeText,
    Stream.mkString,
    Effect.timeout(within),
    Effect.orElseSucceed(() => ""),
    Effect.map((text) => ({
      status: response.status,
      body: Schema.decodeUnknownOption(Schema.fromJsonString(schema))(text),
    })),
  );

/**
 * Asks what signs you in to `service` for something. What it says is a stranger's: goodbots goes only to addresses on
 * the web with https, but for the service's own host, and for a service on your own network. A host has `within` to
 * answer, and then to send it.
 */
export const make = Effect.fnUntraced(function* (
  service: URL,
  within: Duration.Input = "10 seconds",
) {
  const outside = yield* Reaching.make({ privateOk: false });
  const own = yield* Reaching.make({ privateOk: true });

  const mayBeOwn = (to: URL) => to.host === service.host || isOwn(service);

  const answerOf = (request: HttpClientRequest.HttpClientRequest) =>
    (mayBeOwn(new URL(request.url)) ? own : outside)(request).pipe(
      Effect.timeoutOrElse({
        duration: within,
        orElse: () => Effect.fail(Disconnected.cases.NoAnswer.make({})),
      }),
    );

  /** What to tell you when `request` got no answer goodbots can use. */
  const whyNot =
    ({ url }: HttpClientRequest.HttpClientRequest) =>
    (why: Effect.Error<ReturnType<typeof answerOf>>) => {
      const host = hostOf(new URL(url));

      return Predicate.isTagged(why, "NoAnswer") || Predicate.isTagged(why, "Dial.Unreached")
        ? refused(NoSignIn.cases.NoAnswer.make({ host }))
        : unsuitable(`it sends goodbots to ${host}, where goodbots doesn't go`);
    };

  const send = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.mapError(answerOf(request), whyNot(request));

  const json = <A, I>(request: HttpClientRequest.HttpClientRequest, schema: Schema.Codec<A, I>) =>
    Effect.flatMap(send(request), (response) => read(response, schema, within));

  /** The document at `address`, if `schema` reads it. A redirect isn't one, as to a page that signs you in. */
  const document = <A, I>(address: string, schema: Schema.Codec<A, I>) => {
    const request = HttpClientRequest.get(address, { acceptJson: true });

    return answerOf(request).pipe(
      Effect.flatMap((response) => read(response, schema, within)),
      Effect.map(({ status, body }) => (status === 200 ? body : Option.none<A>())),
      Effect.catchTags({
        Moved: () => Effect.succeedNone,
        BadAnswer: () => Effect.succeedNone,
      }),
      Effect.mapError(whyNot(request)),
    );
  };

  /**
   * Whether goodbots, or your browser, may be sent to `address`. Without https only on your own network, where a service
   * that answered goodbots without it is too.
   */
  const isUsable = (address: string) => {
    const to = URL.parse(address);

    return (
      to?.protocol === "https:" ||
      (to?.protocol === "http:" &&
        (to.host === service.host ? service.protocol === "http:" : isOwn(service) && isOwn(to)))
    );
  };

  return { send, json, document, isUsable };
});

export * as SignInHttp from "./sign-in-http.ts";
