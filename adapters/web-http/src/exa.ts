import type { Web } from "@goodbots/core/web";
import { SearchFailed, SearchHit } from "@goodbots/domain/web";
import type { Redacted } from "effect";
import { Array, Effect, Option, Redacted as Secret, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { HttpClientRequest, HttpClientResponse } from "effect/http";

/** The most characters of a page a result quotes. */
const snippetChars = 500;

/** What Exa answers, as far as goodbots reads it; it sends more. */
const Answer = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      title: Schema.optionalKey(Schema.NullOr(Schema.String)),
      url: Schema.String,
      publishedDate: Schema.optionalKey(Schema.NullOr(Schema.String)),
      highlights: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
    }),
  ),
});

const hitOf = Schema.decodeUnknownOption(SearchHit);

/** Exa's results as hits: one whose address goodbots wouldn't open is left out. */
const hitsOf = ({ results }: typeof Answer.Type) =>
  Array.filterMap(results, ({ title, url, publishedDate, highlights }) => {
    const hit = hitOf({
      title: title || url,
      url,
      // A cut in the middle of a character such as an emoji would leave half of it.
      snippet: Array.join(highlights ?? [], " … ")
        .slice(0, snippetChars)
        .replace(/[\uD800-\uDBFF]$/, ""),
    });

    // The day is enough for the model; Exa writes the time too.
    const dated = Option.map(hit, (found) =>
      publishedDate ? SearchHit.make({ ...found, published: publishedDate.slice(0, 10) }) : found,
    );

    return Result.fromOption(dated, () => undefined);
  });

const unavailable = new SearchFailed({
  reason: "unavailable",
  detail: "The search service didn't answer. Try once more, then answer without it.",
});

/** Why Exa refused with `status`, for the model. */
const failureOf = (status: number) => {
  if (status === 401 || status === 403) {
    return new SearchFailed({
      reason: "refused",
      detail: "The search service refused goodbots' key. Tell the user to check EXA_API_KEY.",
    });
  }

  // 402 is a spent plan, 429 too many searches at once.
  return status === 402 || status === 429
    ? new SearchFailed({
        reason: "limited",
        detail:
          "The search service is rate-limited or out of credit. Wait before searching again, or answer from what you have.",
      })
    : unavailable;
};

/**
 * Exa's search at `address`, with `key`: each result's title, address, date and up to 500 characters of the passages
 * that match the query. Anything Exa or the network does wrong is a `SearchFailed`, never a defect.
 */
export const searcher = (
  client: HttpClient.HttpClient,
  key: Redacted.Redacted,
  address: string,
): Web.Searcher => ({
  name: "Exa",
  search: Effect.fn("Exa.search")(function* (query: string, limit: number) {
    const request = HttpClientRequest.post(`${address}/search`).pipe(
      HttpClientRequest.setHeader("x-api-key", Secret.value(key)),
      HttpClientRequest.bodyJsonUnsafe({
        query,
        numResults: limit,
        contents: { highlights: { maxCharacters: snippetChars } },
      }),
    );

    const ask = Effect.gen(function* () {
      // A lost connection, a slow answer and one goodbots can't read all mean the same to the model.
      const response = yield* client.execute(request).pipe(
        Effect.tapError((error) => Effect.logWarning("Exa couldn't be reached", error.message)),
        Effect.mapError(() => unavailable),
      );

      if (response.status < 200 || response.status >= 300) {
        return yield* failureOf(response.status);
      }

      return yield* HttpClientResponse.schemaBodyJson(Answer)(response).pipe(
        Effect.map(hitsOf),
        Effect.tapError((error) =>
          Effect.logWarning("Exa's answer couldn't be read", error.message),
        ),
        Effect.mapError(() => unavailable),
      );
    }).pipe(
      Effect.timeoutOrElse({ duration: "15 seconds", orElse: () => Effect.fail(unavailable) }),
    );

    const [took, answered] = yield* ask.pipe(Effect.result, Effect.timed);

    yield* Effect.logInfo("Searched with Exa").pipe(
      Effect.annotateLogs({
        hits: Result.isSuccess(answered) ? answered.success.length : answered.failure.reason,
        took,
      }),
    );

    return yield* Effect.fromResult(answered);
  }),
});

export * as Exa from "./exa.ts";
