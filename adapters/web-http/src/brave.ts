import type { Search } from "@goodbots/core/search";
import type { Redacted } from "effect";
import { Array, Redacted as Secret, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { Searching } from "./searching.ts";

/** What Brave answers, as far as goodbots reads it. A search with no web results has no `web`. */
const Answer = Schema.Struct({
  web: Schema.optionalKey(
    Schema.Struct({
      results: Schema.Array(
        Schema.Struct({
          title: Schema.String,
          url: Schema.String,
          description: Schema.optionalKey(Schema.NullOr(Schema.String)),
          page_age: Schema.optionalKey(Schema.NullOr(Schema.String)),
        }),
      ),
    }),
  ),
});

/** Why Brave refused, for the model. Brave answers an unknown key with 422, as it does a query it won't take. */
const failureOf = (status: number, body: string) => {
  if (status === 401 || status === 403 || body.includes("SUBSCRIPTION_TOKEN_INVALID")) {
    return Searching.refused(
      "The search service refused goodbots' key. Tell the user to check BRAVE_API_KEY.",
    );
  }

  // 402 is a spent plan, 429 too many searches in a second or a month.
  return status === 402 || status === 429 ? Searching.limited : Searching.unavailable;
};

/** Brave's search at `address`, with `key`: each result's title, address, day and up to 500 characters of its extract. */
const searcher = (
  client: HttpClient.HttpClient,
  key: Redacted.Redacted,
  address: string,
): Search.Interface => ({
  name: "Brave",
  search: (query, limit) =>
    Searching.ask({
      name: "Brave",
      client,
      limit,
      request: HttpClientRequest.get(`${address}/res/v1/web/search`).pipe(
        HttpClientRequest.setHeader("X-Subscription-Token", Secret.value(key)),
        // Without `text_decorations` off, Brave marks the matching words with <strong>.
        HttpClientRequest.setUrlParams({ q: query, count: `${limit}`, text_decorations: "false" }),
      ),
      read: Searching.json(Answer, ({ web }) =>
        Searching.hits(
          Array.map(web?.results ?? [], ({ title, url, description, page_age }) => ({
            title,
            url,
            snippet: description ?? "",
            published: page_age,
          })),
        ),
      ),
      failure: failureOf,
    }),
});

/** Search with Brave, with `key`. Brave is asked at `address`. */
export const layer = (key: Redacted.Redacted, address = "https://api.search.brave.com") =>
  Searching.layer((client) => searcher(client, key, address));

export * as Brave from "./brave.ts";
