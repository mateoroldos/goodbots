import {
  Array,
  Cause,
  Config,
  Console,
  DateTime,
  Duration,
  Effect,
  Fiber,
  FiberHandle,
  FileSystem,
  Option,
  Predicate,
  Schedule,
  Schema,
  Semaphore,
  String,
} from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";

const issuer = "https://auth.openai.com";

/** Codex CLI's OAuth client, which Hermes and OpenClaw sign in with too: OpenAI has issued none to goodbots. */
const clientId = "app_EMoamEEZ73f0CkXaXp7hrann";

/** Where a ChatGPT plan's requests go: the Responses API that Codex uses. */
export const apiUrl = "https://chatgpt.com/backend-api/codex";

/** Where ChatGPT's own apps have a recording written out. It isn't in OpenAI's docs. */
const transcribeUrl = "https://chatgpt.com/backend-api/transcribe";

const Transcript = Schema.Struct({ text: Schema.String });

const Tokens = Schema.Struct({ accessToken: Schema.String, refreshToken: Schema.String });

type Tokens = typeof Tokens.Type;

const Granted = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.optionalKey(Schema.String),
});

const Claims = Schema.Struct({
  exp: Schema.optionalKey(Schema.Finite),
  "https://api.openai.com/auth": Schema.optionalKey(
    Schema.Struct({ chatgpt_account_id: Schema.optionalKey(Schema.String) }),
  ),
});

/** What the access token says about itself: when it expires, and which ChatGPT account it signs in. */
const claimsOf = (accessToken: string) =>
  Option.flatMap(Array.get(String.split(accessToken, "."), 1), (payload) =>
    Option.flatMap(Schema.decodeOption(Schema.StringFromBase64Url)(payload), (json) =>
      Schema.decodeOption(Schema.fromJsonString(Claims))(json),
    ),
  );

const file = Config.String("GOODBOTS_CHATGPT_AUTH").pipe(Config.withDefault("data/chatgpt.json"));

/** Not signed in, and why, in the log: never the error itself, which can hold a token. */
const unusable = (why: string) =>
  Effect.as(
    Effect.logWarning(
      `ChatGPT sign-in unusable: ${why}. Sign in again with bun run login:chatgpt.`,
    ),
    Option.none<never>(),
  );

/** Posts a form or JSON to OpenAI's sign-in server and decodes the answer; any other status fails. */
const ask = <A>(request: HttpClientRequest.HttpClientRequest, schema: Schema.Codec<A, unknown>) =>
  Effect.flatMap(HttpClient.HttpClient, (client) =>
    client
      .execute(request)
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
      ),
  );

const grant = (params: Record<string, string>) =>
  ask(
    HttpClientRequest.post(`${issuer}/oauth/token`).pipe(HttpClientRequest.bodyUrlParams(params)),
    Granted,
  );

/**
 * The ChatGPT plan you signed in with `bun run login:chatgpt`, in `GOODBOTS_CHATGPT_AUTH` (default
 * `data/chatgpt.json`, readable by you only; `bun run dev` and the sign-in script both use the repo's
 * `data/chatgpt.json`). Its access token is refreshed five minutes before it expires, one refresh at a time, since
 * OpenAI accepts each refresh token once. Use one file per server: two servers refreshing it would spend the same
 * refresh token twice.
 */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const client = yield* HttpClient.HttpClient;
  const path = yield* file;
  const refreshing = yield* Semaphore.make(1);
  const reading = yield* FiberHandle.make<Option.Option<Tokens>, never>();

  // Written whole to a file beside it, then renamed over it, so a crash never leaves half a file; readable by you only.
  const save = (tokens: Tokens) =>
    Effect.gen(function* () {
      const json = yield* Schema.encodeEffect(Schema.fromJsonString(Tokens))(tokens);
      const next = `${path}.next`;

      yield* fileSystem.writeFileString(next, json, { mode: 0o600 });
      yield* fileSystem.chmod(next, 0o600);
      yield* fileSystem.rename(next, path);
    });

  const fresh = (tokens: Tokens) =>
    Effect.gen(function* () {
      const expires = Option.flatMap(claimsOf(tokens.accessToken), ({ exp }) =>
        Option.fromNullishOr(exp),
      );

      const now = yield* DateTime.now;

      if (Option.isNone(expires) || expires.value - DateTime.toEpochMillis(now) / 1000 > 300) {
        return tokens;
      }

      // OpenAI spends the old refresh token as it grants a new one, so the new one is saved even if the turn stops.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const granted = yield* grant({
            grant_type: "refresh_token",
            refresh_token: tokens.refreshToken,
            client_id: clientId,
          }).pipe(Effect.timeout("30 seconds"));

          const next = {
            accessToken: granted.access_token,
            refreshToken: granted.refresh_token ?? tokens.refreshToken,
          };

          yield* save(next);

          return next;
        }),
      );
    });

  // No file means you never signed in; anything else is a sign-in that broke, and the log says how.
  const read = Effect.gen(function* () {
    const json = yield* fileSystem.readFileString(path).pipe(
      Effect.asSome,
      Effect.catchTag("PlatformError", (error) =>
        Predicate.isTagged(error.reason, "NotFound")
          ? Effect.succeedNone
          : unusable(`can't read ${path} (${error.reason._tag})`),
      ),
    );

    if (Option.isNone(json)) {
      return Option.none<Tokens>();
    }

    const stored = yield* Schema.decodeEffect(Schema.fromJsonString(Tokens))(json.value).pipe(
      Effect.asSome,
      Effect.catchTag("SchemaError", () => unusable(`${path} isn't a sign-in`)),
    );

    if (Option.isNone(stored)) {
      return Option.none<Tokens>();
    }

    return yield* fresh(stored.value).pipe(
      Effect.asSome,
      Effect.catchTags({
        HttpClientError: (error) =>
          unusable(`refreshing it failed (${error.response?.status ?? error.reason._tag})`),
        SchemaError: () => unusable("OpenAI's refresh answer didn't decode"),
        PlatformError: (error) => unusable(`saving ${path} failed (${error.reason._tag})`),
        TimeoutError: () => unusable("OpenAI didn't refresh it in 30 seconds"),
      }),
    );
  }).pipe(Effect.provideService(HttpClient.HttpClient, client));

  // Requests share one read, in a fiber of its own: a turn stops at once while a refresh goes on.
  const tokens = Effect.flatMap(
    refreshing.withPermit(
      Effect.flatMap(
        FiberHandle.get(reading),
        Option.match({ onNone: () => FiberHandle.run(reading, read), onSome: Effect.succeed }),
      ),
    ),
    Fiber.join,
  );

  /** Signs a request to the ChatGPT plan, naming goodbots as the client. None without a sign-in. */
  const signed = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.map(
      tokens,
      Option.map(({ accessToken }) =>
        request.pipe(
          HttpClientRequest.bearerToken(accessToken),
          HttpClientRequest.setHeaders({
            originator: "goodbots",
            "User-Agent": "goodbots",
            ...Option.match(
              Option.flatMap(claimsOf(accessToken), (claims) =>
                Option.fromNullishOr(claims["https://api.openai.com/auth"]?.chatgpt_account_id),
              ),
              { onNone: () => ({}), onSome: (account) => ({ "ChatGPT-Account-ID": account }) },
            ),
          }),
        ),
      ),
    );

  /** Signs a request. Without a sign-in it goes unsigned, and the provider's refusal tells you to sign in. */
  const authorize = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.map(
      signed(request),
      Option.getOrElse(() => request),
    );

  /**
   * What is said in `recording`, as the ChatGPT plan writes it out. It reads the format from the file's name. Without a
   * sign-in the recording stays here.
   */
  const transcribe = (recording: Blob, fileName: string) => {
    const form = new FormData();

    form.append("file", recording, fileName);

    return HttpClientRequest.post(transcribeUrl).pipe(
      HttpClientRequest.bodyFormData(form),
      signed,
      Effect.flatMap(Effect.fromOption),
      Effect.mapError(() => new Cause.NoSuchElementError("goodbots isn't signed in to ChatGPT")),
      Effect.flatMap((request) => ask(request, Transcript)),
      Effect.map(({ text }) => text),
      Effect.provideService(HttpClient.HttpClient, client),
    );
  };

  /** Whether there is a sign-in to sign requests with. It isn't read, so it may have run out. */
  const isSignedIn = Effect.orElseSucceed(fileSystem.exists(path), () => false);

  return { authorize, transcribe, isSignedIn, save };
});

const DeviceCode = Schema.Struct({
  device_auth_id: Schema.String,
  user_code: Schema.String,
  interval: Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite])),
});

const Authorized = Schema.Struct({
  authorization_code: Schema.String,
  code_verifier: Schema.String,
});

/** Signs in to your ChatGPT plan with a code you enter at OpenAI, and saves the tokens. */
export const login = Effect.gen(function* () {
  const account = yield* make;

  const device = yield* ask(
    HttpClientRequest.post(`${issuer}/api/accounts/deviceauth/usercode`).pipe(
      HttpClientRequest.bodyJsonUnsafe({ client_id: clientId }),
    ),
    DeviceCode,
  );

  yield* Console.log(
    `Open ${issuer}/codex/device and enter ${device.user_code}. Waiting for you to sign in…`,
  );

  // OpenAI answers 403 or 404 until you finish signing in.
  const authorized = yield* ask(
    HttpClientRequest.post(`${issuer}/api/accounts/deviceauth/token`).pipe(
      HttpClientRequest.bodyJsonUnsafe({
        device_auth_id: device.device_auth_id,
        user_code: device.user_code,
      }),
    ),
    Authorized,
  ).pipe(
    Effect.retry({
      while: (error) =>
        HttpClientError.isHttpClientError(error) &&
        (error.response?.status === 403 || error.response?.status === 404),
      schedule: Schedule.spaced(Duration.seconds(Math.max(3, Number(device.interval) || 5))),
    }),
    Effect.timeout("15 minutes"),
  );

  const granted = yield* grant({
    grant_type: "authorization_code",
    code: authorized.authorization_code,
    redirect_uri: `${issuer}/deviceauth/callback`,
    client_id: clientId,
    code_verifier: authorized.code_verifier,
  });

  if (granted.refresh_token === undefined) {
    return yield* Effect.die("OpenAI signed you in without a refresh token. Sign in again.");
  }

  yield* account.save({ accessToken: granted.access_token, refreshToken: granted.refresh_token });

  yield* Console.log("Signed in. Agents can use chatgpt/<model>, such as chatgpt/gpt-6-luna.");
}).pipe(Effect.scoped);

export * as ChatGpt from "./chatgpt.ts";
