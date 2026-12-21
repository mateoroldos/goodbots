import type { Search } from "@goodbots/core/search";
import type { Redacted } from "effect";
import { Array, Redacted as Secret, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { Searching } from "./searching.ts";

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

/** Why Exa refused with `status`, for the model. */
const failureOf = (status: number) => {
  if (status === 401 || status === 403) {
    return Searching.refused(
      "The search service refused goodbots' key. Tell the user to check EXA_API_KEY.",
    );
  }

  // 402 is a spent plan, 429 too many searches at once.
  return status === 402 || status === 429 ? Searching.limited : Searching.unavailable;
};

/**
 * Exa's search at `address`, with `key`: each result's title, address, day and up to 500 characters of the passages
 * that match the query.
 */
const searcher = (
  client: HttpClient.HttpClient,
  key: Redacted.Redacted,
  address: string,
): Search.Interface => ({
  name: "Exa",
  search: (query, limit) =>
    Searching.ask({
      name: "Exa",
      client,
      limit,
      request: HttpClientRequest.post(`${address}/search`).pipe(
        HttpClientRequest.setHeader("x-api-key", Secret.value(key)),
        HttpClientRequest.bodyJsonUnsafe({
          query,
          numResults: limit,
          contents: { highlights: { maxCharacters: Searching.snippetChars } },
        }),
      ),
      read: Searching.json(Answer, ({ results }) =>
        Searching.hits(
          Array.map(results, ({ title, url, publishedDate, highlights }) => ({
            title,
            url,
            snippet: Array.join(highlights ?? [], " … "),
            published: publishedDate,
          })),
        ),
      ),
      failure: failureOf,
    }),
});

/** Search with Exa, with `key`. Exa is asked at `address`. */
export const layer = (key: Redacted.Redacted, address = "https://api.exa.ai") =>
  Searching.layer((client) => searcher(client, key, address));

export * as Exa from "./exa.ts";
