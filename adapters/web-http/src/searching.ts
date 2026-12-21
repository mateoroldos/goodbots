import { Search } from "@goodbots/core/search";
import { SearchFailed, SearchHit } from "@goodbots/domain/web";
import type { Schema as SchemaType } from "effect";
import { Array, Effect, Layer, Option, Result, Schema } from "effect";
import type { HttpClientRequest } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";

/** The most characters of a page a result quotes. */
export const snippetChars = 500;

/** The service refused goodbots: `detail` says what the user should check. */
export const refused = (detail: string) => new SearchFailed({ reason: "refused", detail });

export const limited = new SearchFailed({
  reason: "limited",
  detail:
    "The search service is rate-limited or out of credit. Wait before searching again, or answer from what you have.",
});

export const unavailable = new SearchFailed({
  reason: "unavailable",
  detail: "The search service didn't answer. Try once more, then answer without it.",
});

const hitOf = Schema.decodeUnknownOption(SearchHit);

/**
 * One result as a hit, or nothing when goodbots wouldn't open its address. A result with no title shows its address;
 * the extract stops at 500 characters; of the date, the day is enough for the model.
 */
const hit = (found: {
  readonly title: string | null | undefined;
  readonly url: string | null | undefined;
  readonly snippet: string;
  readonly published: string | null | undefined;
}) => {
  const read = hitOf({
    title: found.title || found.url,
    url: found.url,
    // A cut in the middle of a character such as an emoji would leave half of it.
    snippet: found.snippet.slice(0, snippetChars).replace(/[\uD800-\uDBFF]$/, ""),
  });

  const day = /^\d{4}-\d{2}-\d{2}/.exec(found.published ?? "")?.[0];

  return Option.map(read, (hit) =>
    day === undefined ? hit : SearchHit.make({ ...hit, published: day }),
  );
};

/** The results a service gave, as hits. */
export const hits = (found: ReadonlyArray<Parameters<typeof hit>[0]>) =>
  Array.filterMap(found, (one) => Result.fromOption(hit(one), () => undefined));

/** Reads a service's answer as JSON that fits `answer`, and takes its `hits`. One it can't read is `unavailable`. */
export const json =
  <S extends SchemaType.Top>(answer: S, hits: (answer: S["Type"]) => ReadonlyArray<SearchHit>) =>
  (response: HttpClientResponse.HttpClientResponse) =>
    HttpClientResponse.schemaBodyJson(answer)(response).pipe(
      Effect.map(hits),
      Effect.tapError((error) =>
        Effect.logWarning("A search service's answer couldn't be read", error.message),
      ),
      Effect.mapError(() => unavailable),
    );

/**
 * Asks the service `name` with `request` and reads its answer with `read`. Anything the service or the network does wrong is a
 * `SearchFailed`, never a defect: `failure` says which, from the status and the body of a refusal. Logs the service,
 * the hit count or the reason, and the time; never the key or the query.
 */
export const ask = <R>(options: {
  readonly name: string;
  readonly client: HttpClient.HttpClient;
  readonly request: HttpClientRequest.HttpClientRequest;
  /** The most hits to give back, whatever the service sends. */
  readonly limit: number;
  readonly read: (
    response: HttpClientResponse.HttpClientResponse,
  ) => Effect.Effect<ReadonlyArray<SearchHit>, SearchFailed, R>;
  readonly failure: (status: number, body: string) => SearchFailed;
}) =>
  Effect.gen(function* () {
    const reading = Effect.gen(function* () {
      // A lost connection, a slow answer and one goodbots can't read all mean the same to the model.
      const response = yield* options.client.execute(options.request).pipe(
        // A redirect would carry the key to wherever it points.
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        // No span records the request: its address or body holds the query.
        Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.tapError((error) =>
          Effect.logWarning(`${options.name} couldn't be reached`, error.message),
        ),
        Effect.mapError(() => unavailable),
      );

      if (response.status < 200 || response.status >= 300) {
        const body = yield* Effect.orElseSucceed(response.text, () => "");

        return yield* options.failure(response.status, body);
      }

      return Array.take(yield* options.read(response), options.limit);
    }).pipe(
      Effect.timeoutOrElse({ duration: "15 seconds", orElse: () => Effect.fail(unavailable) }),
    );

    const [took, answered] = yield* reading.pipe(Effect.result, Effect.timed);

    yield* Effect.logInfo(`Searched with ${options.name}`).pipe(
      Effect.annotateLogs({
        hits: Result.isSuccess(answered) ? answered.success.length : answered.failure.reason,
        took,
      }),
    );

    return yield* Effect.fromResult(answered);
  }).pipe(Effect.withSpan(`${options.name}.search`));

/** Search with the service `make` gives, over the HTTP client it is built with. */
export const layer = (make: (client: HttpClient.HttpClient) => Search.Interface) =>
  Layer.effect(
    Search.Service,
    Effect.gen(function* () {
      return Option.some(make(yield* HttpClient.HttpClient));
    }),
  );

export * as Searching from "./searching.ts";
