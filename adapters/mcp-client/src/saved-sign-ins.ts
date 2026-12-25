import { createHash } from "node:crypto";
import type { ConnectionId } from "@goodbots/domain/connection";
import { Disconnected } from "@goodbots/domain/connection";
import { NoSignIn } from "@goodbots/domain/sign-in";
import {
  Clock,
  Duration,
  Effect,
  Fiber,
  FiberMap,
  FileSystem,
  Option,
  Path,
  Redacted,
  Schema,
  Semaphore,
} from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import type { HttpClient, UrlParams } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { SignInHttp } from "./sign-in-http.ts";
import { ConnectionHttp } from "./connection-http.ts";
import { Discovery } from "./discovery.ts";
import { Google } from "./google.ts";

/** How long a sign-in waits for your browser to come back. */
const toSignIn = Duration.toMillis("10 minutes");

/**
 * How long a service has to renew one. Longer than for the rest: a renewal it did and goodbots didn't hear of ends the
 * sign-in, as it takes each renewal token once.
 */
const toRenew = "30 seconds";

/** How long goodbots waits for a renewal when it stops. */
const toStop = "10 seconds";

/** How long before its end an access is renewed, but never before half its life. */
const early = Duration.toMillis("1 minute");

const Secret = Schema.RedactedFromValue(Schema.NonEmptyString);

/** goodbots, as a service knows it. */
const Client = Schema.Struct({
  id: Schema.NonEmptyString,
  secret: Schema.optional(Secret),
  /** Whether the secret goes in a header, not among the fields. */
  inHeader: Schema.Boolean,
});

type Client = typeof Client.Type;

/** A sign-in as its file holds it. It is good for one connection at one address. */
const Saved = Schema.Struct({
  url: Schema.String,
  /** Where it is renewed. */
  tokenUrl: Schema.String,
  resource: Schema.String,
  client: Client,
  /** None once it ended. */
  access: Schema.optional(Secret),
  /** When to renew `access`, in milliseconds, if the service said when it ends. */
  renewAt: Schema.optional(Schema.Finite),
  renew: Schema.optional(Secret),
});

type Saved = typeof Saved.Type;

const SavedText = Schema.fromJsonString(Saved);

const Registered = Schema.Struct({
  client_id: Schema.NonEmptyString,
  client_secret: Schema.optionalKey(Secret),
  token_endpoint_auth_method: Schema.optionalKey(Schema.String),
});

const Granted = Schema.Struct({
  access_token: Secret.check(Schema.makeFilter((token) => !ConnectionHttp.isMalformed(token))),
  token_type: Schema.String.check(Schema.isPattern(/^bearer$/i)),
  // Some write these two as null, empty or a text. That mustn't cost the sign-in: the code is spent.
  expires_in: Schema.optionalKey(Schema.Unknown),
  refresh_token: Schema.optionalKey(Schema.Unknown),
});

const decodeSeconds = Schema.decodeUnknownOption(
  Schema.Union([Schema.Finite, Schema.FiniteFromString]).check(Schema.isGreaterThan(0)),
);

const decodeSecret = Schema.decodeUnknownOption(Secret);

const Refusal = Schema.Struct({ error: Schema.String });

/** An access goodbots can't use. */
const Unusable = Schema.Struct({ access_token: Schema.Unknown });

const Answer = Schema.Union([Granted, Refusal, Unusable]);

const isGranted = Schema.is(Granted);
const isRefusal = Schema.is(Refusal);

/** A sign-in that waits for your browser to come back. */
interface Waiting {
  readonly id: ConnectionId;
  readonly url: string;
  readonly service: Discovery.Discovered;
  readonly client: Client;
  readonly returnTo: string;
  readonly verifier: string;
  readonly browser: string;
  readonly until: number;
}

const { refused } = SignInHttp;
const notWaiting = refused(NoSignIn.cases.NotWaiting.make({}));
const ended = Disconnected.cases.NeedsSignIn.make({ why: "ended" });

const scopeOf = (scopes: ReadonlyArray<string>) =>
  scopes.length === 0 ? undefined : scopes.join(" ");

/** A request for a token, which says who asks the way the service wants. */
const grant = (
  tokenUrl: string,
  { id, secret, inHeader }: Client,
  params: UrlParams.CoercibleRecord,
) => {
  const request = HttpClientRequest.post(tokenUrl, { acceptJson: true });

  return secret !== undefined && inHeader
    ? request.pipe(
        // Each encoded first (RFC 6749 §2.3.1).
        HttpClientRequest.basicAuth(
          encodeURIComponent(id),
          encodeURIComponent(Redacted.value(secret)),
        ),
        HttpClientRequest.bodyUrlParams(params),
      )
    : HttpClientRequest.bodyUrlParams(request, {
        ...params,
        client_id: id,
        client_secret: secret,
      });
};

/** The tokens of one connection at one address, as each request needs them. */
export interface Tokens {
  /** The one to send, renewed when it is about to end. None when you never signed in. */
  readonly now: Effect.Effect<Option.Option<Redacted.Redacted>, Disconnected>;
  /** Another one, once the service refused `used`. */
  readonly after: (used: Redacted.Redacted) => Effect.Effect<Redacted.Redacted, Disconnected>;
}

/** `saved` with what a service just gave. One that gives no other renewal token takes the last one again. */
const withTokens = (saved: Saved, granted: typeof Granted.Type) =>
  Effect.map(Clock.currentTimeMillis, (now): Saved => ({
    ...saved,
    access: granted.access_token,
    renewAt: Option.getOrUndefined(
      Option.map(
        decodeSeconds(granted.expires_in),
        (seconds) => now + seconds * 1000 - Math.min(early, seconds * 500),
      ),
    ),
    renew: Option.getOrElse(decodeSecret(granted.refresh_token), () => saved.renew),
  }));

/** The sign-ins in `folder`, a file each, that only you can read. */
export const make = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom;
  const context = yield* Effect.context<HttpClient.HttpClient>();

  const waiting = new Map<string, Waiting>();

  /** The renewals that run, by connection and address. */
  const renewals = yield* FiberMap.make<string, Option.Option<Redacted.Redacted>, Disconnected>();

  // Stopping goodbots waits for them, so as not to lose a token that a service has given out.
  yield* Effect.addFinalizer(() =>
    Effect.forEach(renewals, ([, renewal]) => Fiber.await(renewal), {
      concurrency: "unbounded",
      discard: true,
    }).pipe(Effect.timeoutOption(toStop)),
  );

  /**
   * One at a time for each connection writes its file. A service takes each renewal token once, and a sign-in you delete
   * while a service answers must stay deleted.
   */
  const locks = new Map<string, Semaphore.Semaphore>();

  const alone = (id: ConnectionId) => {
    const lock = locks.get(id) ?? Semaphore.makeUnsafe(1);

    locks.set(id, lock);

    return Semaphore.withPermit(lock);
  };

  const fileOf = (id: ConnectionId) => path.join(folder, `${id}.json`);

  const asking = (url: string, within?: Duration.Input) =>
    Effect.provideContext(SignInHttp.make(new URL(url), within), context);

  const secret = Effect.map(random.randomBytes(32), (bytes) =>
    Buffer.from(bytes).toString("base64url"),
  );

  /** What the file of `id` holds, when it is for `url`: a changed address never gets the old one's token. */
  const read = Effect.fnUntraced(function* (id: ConnectionId, url: string) {
    const text = yield* Effect.option(fileSystem.readFileString(fileOf(id)));
    const saved = Option.flatMap(text, Schema.decodeUnknownOption(SavedText));

    return Option.filter(saved, (saved) => saved.url === url);
  });

  /** Written whole to a file beside it, then renamed over it, so a crash never leaves half a file. */
  const save = Effect.fnUntraced(function* (id: ConnectionId, saved: Saved) {
    const next = `${fileOf(id)}.next`;

    yield* fileSystem.makeDirectory(folder, { recursive: true, mode: 0o700 });
    yield* fileSystem.writeFileString(next, yield* Schema.encodeEffect(SavedText)(saved), {
      mode: 0o600,
    });
    yield* fileSystem.chmod(next, 0o600);
    yield* fileSystem.rename(next, fileOf(id));
  });

  /** goodbots as `service` knows it from now on. */
  const registered = Effect.fnUntraced(function* (
    url: string,
    { registerUrl, scopes }: Discovery.Discovered,
    returnTo: string,
  ) {
    const { json } = yield* asking(url);

    if (Option.isNone(registerUrl)) {
      return yield* refused(NoSignIn.cases.NeedsClient.make({}));
    }

    const { status, body } = yield* json(
      HttpClientRequest.post(registerUrl.value, { acceptJson: true }).pipe(
        HttpClientRequest.bodyJsonUnsafe({
          client_name: "goodbots",
          redirect_uris: [returnTo],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          application_type: "native",
          scope: scopeOf(scopes),
        }),
      ),
      Registered,
    );

    if (Option.isNone(body)) {
      return yield* status >= 500
        ? refused(NoSignIn.cases.NoAnswer.make({ host: new URL(registerUrl.value).host }))
        : refused(NoSignIn.cases.NeedsClient.make({}));
    }

    const { client_id: id, client_secret: secret, token_endpoint_auth_method: how } = body.value;

    return { id, secret, inHeader: how === "client_secret_basic" } satisfies Client;
  });

  /**
   * Starts a sign-in to the service at `url`, which sends your browser back to `returnTo`. `goTo` is where the browser
   * goes, and `browser` is what it must show when it comes back. goodbots registers itself there, unless you made it a
   * client of your `own`.
   */
  const start = Effect.fn("SavedSignIns.start")(function* (
    id: ConnectionId,
    url: string,
    returnTo: string,
    own: Option.Option<Pick<Client, "id" | "secret">>,
  ) {
    const service = yield* Effect.provideContext(Discovery.discover(url), context);

    const client = Option.isSome(own)
      ? { ...own.value, inHeader: service.takesHeader }
      : yield* registered(url, service, returnTo);

    const [state, verifier, browser] = yield* Effect.all([secret, secret, secret]);
    const now = yield* Clock.currentTimeMillis;

    // One for each connection: a second one takes the place of the first.
    for (const [key, other] of waiting) {
      if (other.id === id || other.until <= now) {
        waiting.delete(key);
      }
    }

    waiting.set(state, {
      id,
      url,
      service,
      client,
      returnTo,
      verifier,
      browser,
      until: now + toSignIn,
    });

    const goTo = new URL(service.authorizeUrl);

    const params = {
      response_type: "code",
      client_id: client.id,
      redirect_uri: returnTo,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: service.resource,
      scope: scopeOf(service.scopes),
      ...Google.paramsFor(service.issuer),
    };

    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) {
        goTo.searchParams.set(name, value);
      }
    }

    return { goTo: goTo.href, browser };
  });

  /** Ends the sign-in that `answer`, the address your browser came back to, is for. Answers which connection it is. */
  const finish = Effect.fn("SavedSignIns.finish")(function* (answer: string, browser: string) {
    const params = URL.parse(answer)?.searchParams;
    const state = params?.get("state") ?? "";
    const found = waiting.get(state);
    const now = yield* Clock.currentTimeMillis;

    if (found === undefined || found.browser !== browser || found.until <= now) {
      return yield* notWaiting;
    }

    // Once: whatever comes of it, the same answer never works again.
    waiting.delete(state);

    const { id, url, service, client, returnTo, verifier } = found;
    const host = SignInHttp.hostOf(new URL(service.issuer));
    const issuer = params?.get("iss") ?? undefined;

    // Another server's answer, which may be there to have goodbots send it this one's code (RFC 9207).
    if (issuer === undefined ? service.namesItself : issuer !== service.issuer) {
      return yield* SignInHttp.unsuitable(`the answer isn't from ${host}`);
    }

    const code = params?.get("code") ?? "";

    if (code === "") {
      return yield* refused(
        params?.get("error") === "access_denied"
          ? NoSignIn.cases.Declined.make({})
          : NoSignIn.cases.Unsuitable.make({ what: `${host} ended it with an error` }),
      );
    }

    yield* Effect.gen(function* () {
      const { json } = yield* asking(url);

      const { status, body } = yield* json(
        grant(service.tokenUrl, client, {
          grant_type: "authorization_code",
          code,
          redirect_uri: returnTo,
          code_verifier: verifier,
          resource: service.resource,
        }),
        Granted,
      );

      if (status === 200 && Option.isNone(body)) {
        return yield* SignInHttp.unsuitable(`${host} gave an access goodbots can't use`);
      }

      if (status !== 200 || Option.isNone(body)) {
        return yield* SignInHttp.unsuitable(
          `${host} answered ${status} when goodbots asked for access`,
        );
      }

      yield* Effect.flatMap(
        withTokens(
          { url, tokenUrl: service.tokenUrl, resource: service.resource, client },
          body.value,
        ),
        (saved) => Effect.orDie(save(id, saved)),
      );
    }).pipe(alone(id));

    return id;
  });

  const saveOrBroke = (id: ConnectionId, saved: Saved) =>
    save(id, saved).pipe(
      Effect.tapError((error) => Effect.logError("Couldn't save a sign-in", error)),
      Effect.mapError(() => Disconnected.cases.Broke.make({})),
    );

  /** Another access for `saved`, kept before it is used, as the old renewal token is spent. */
  const renewed = Effect.fnUntraced(function* (id: ConnectionId, saved: Saved) {
    const { url, tokenUrl, resource, client, renew } = saved;

    if (renew === undefined) {
      yield* saveOrBroke(id, { url, tokenUrl, resource, client });

      return yield* Effect.fail(ended);
    }

    // Written once more to see that it can be: with no room for the new token, the old one mustn't be spent.
    yield* saveOrBroke(id, saved);

    const { json } = yield* asking(url, toRenew);

    const { status, body } = yield* json(
      grant(tokenUrl, client, {
        grant_type: "refresh_token",
        refresh_token: renew,
        resource,
      }),
      Answer,
    ).pipe(Effect.mapError(() => Disconnected.cases.NoAnswer.make({})));

    if (Option.isSome(body) && isGranted(body.value)) {
      yield* Effect.flatMap(withTokens(saved, body.value), (saved) => saveOrBroke(id, saved));

      return body.value.access_token;
    }

    // One it gave and goodbots can't use has spent the renewal token all the same.
    const isOver = Option.exists(body, (answer) =>
      isRefusal(answer)
        ? ["invalid_grant", "invalid_client", "unauthorized_client"].includes(answer.error)
        : status === 200,
    );

    if (isOver) {
      yield* saveOrBroke(id, { url, tokenUrl, resource, client });

      return yield* Effect.fail(ended);
    }

    // It may do later: the sign-in stays.
    return yield* Effect.fail(Disconnected.cases.NoAnswer.make({}));
  });

  const tokensOf = (id: ConnectionId, url: string): Tokens => {
    const key = `${id} ${url}`;

    /** The token to send, or what `another` gives when `isSpent`. */
    const saved = Effect.fnUntraced(function* <R>(
      isSpent: (saved: Saved, now: number) => boolean,
      another: (saved: Saved) => Effect.Effect<Option.Option<Redacted.Redacted>, Disconnected, R>,
    ) {
      const found = yield* read(id, url);
      const now = yield* Clock.currentTimeMillis;

      if (Option.isNone(found)) {
        return Option.none();
      }

      const { access } = found.value;

      if (access === undefined) {
        return yield* Effect.fail(ended);
      }

      return isSpent(found.value, now) ? yield* another(found.value) : Option.some(access);
    });

    /** The token to send. Requests share one renewal, in a fiber of its own: each can be stopped while it goes on. */
    const usable = (isSpent: (saved: Saved, now: number) => boolean) => {
      const renewal = saved(isSpent, (saved) => Effect.asSome(renewed(id, saved))).pipe(alone(id));

      return saved(isSpent, () =>
        Effect.suspend(() =>
          Option.match(FiberMap.getUnsafe(renewals, key), {
            onNone: () => FiberMap.run(renewals, key, renewal),
            onSome: Effect.succeed,
          }),
        ).pipe(Effect.flatMap(Fiber.join)),
      );
    };

    return {
      now: usable(
        ({ renewAt, renew }, now) => renewAt !== undefined && renew !== undefined && renewAt <= now,
      ),
      after: (used) =>
        Effect.flatMap(
          usable(
            ({ access }) => access !== undefined && Redacted.value(access) === Redacted.value(used),
          ),
          Option.match({
            onNone: () => Effect.fail(ended),
            onSome: (access) => Effect.succeed(access),
          }),
        ),
    };
  };

  /** Deletes the sign-in of `id`, and one that waits for your browser. */
  const forget = (id: ConnectionId) =>
    Effect.suspend(() => {
      for (const [state, one] of waiting) {
        if (one.id === id) {
          waiting.delete(state);
        }
      }

      return Effect.orDie(fileSystem.remove(fileOf(id), { force: true }));
    }).pipe(alone(id));

  /** Whether a sign-in of `id` at `url` lasts. */
  const isSignedIn = (id: ConnectionId, url: string) =>
    Effect.map(
      read(id, url),
      Option.exists(({ access }) => access !== undefined),
    );

  return { start, finish, tokensOf, isSignedIn, forget };
});

export * as SavedSignIns from "./saved-sign-ins.ts";
