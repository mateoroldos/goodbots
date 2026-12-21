import type { Search } from "@goodbots/core/search";
import { Array, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { Searching } from "./searching.ts";

/** What SearXNG answers, as far as goodbots reads it. */
const Answer = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      title: Schema.optionalKey(Schema.NullOr(Schema.String)),
      url: Schema.optionalKey(Schema.NullOr(Schema.String)),
      content: Schema.optionalKey(Schema.NullOr(Schema.String)),
      publishedDate: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});

/** Why SearXNG refused, for the model. It answers 403 until its settings allow JSON. */
const failureOf = (status: number) => {
  if (status === 401 || status === 403) {
    return Searching.refused(
      "SearXNG refused goodbots. Tell the user to add json to search.formats in its settings.yml, and to check SEARXNG_URL.",
    );
  }

  return status === 429 ? Searching.limited : Searching.unavailable;
};

/**
 * The SearXNG at `address`, yours: each result's title, address, day and up to 500 characters of its extract. SearXNG
 * takes no number of results, so goodbots keeps the first `limit`.
 */
const searcher = (client: HttpClient.HttpClient, address: URL): Search.Interface => ({
  name: "SearXNG",
  search: (query, limit) =>
    Searching.ask({
      name: "SearXNG",
      client,
      limit,
      // An address with a path, such as http://host/searxng, keeps it; a query or a fragment is dropped.
      request: HttpClientRequest.get(
        new URL("search", `${address.origin}${address.pathname.replace(/\/$/, "")}/`),
      ).pipe(HttpClientRequest.setUrlParams({ q: query, format: "json" })),
      read: Searching.json(Answer, ({ results }) =>
        Searching.hits(
          Array.map(results, ({ title, url, content, publishedDate }) => ({
            title,
            url,
            snippet: content ?? "",
            published: publishedDate,
          })),
        ),
      ),
      failure: failureOf,
    }),
});

/** Search with the SearXNG at `address`. */
export const layer = (address: URL) => Searching.layer((client) => searcher(client, address));

export * as SearXng from "./searxng.ts";
