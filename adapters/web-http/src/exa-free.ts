import type { Search } from "@goodbots/core/search";
import { SearchFailed } from "@goodbots/domain/web";
import { Array, Effect, Option, Result, Schema } from "effect";
import type { HttpClient, HttpClientResponse } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { Searching } from "./searching.ts";

/** Exa's hosted MCP server, which answers a search without a key, a few a day for each address that asks. */
const address = "https://mcp.exa.ai/mcp";

/** What the server answers a tool call with, as far as goodbots reads it. */
const Reply = Schema.fromJsonString(
  Schema.Struct({
    error: Schema.optionalKey(Schema.Struct({ message: Schema.optionalKey(Schema.String) })),
    result: Schema.optionalKey(
      Schema.Struct({
        isError: Schema.optionalKey(Schema.Boolean),
        content: Schema.optionalKey(
          Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
        ),
      }),
    ),
  }),
);

const replyOf = Schema.decodeUnknownOption(Reply);

const spent = new SearchFailed({
  reason: "limited",
  detail:
    "Exa's free search is limited, and has no search left right now. Wait before searching again, or answer from what you have; tell the user that an EXA_API_KEY lifts the limit.",
});

/** Why the server refused with `status`, for the model. */
const failureOf = (status: number) => {
  if (status === 429) {
    return spent;
  }

  // It answers without a key only over IPv4, and not through a proxy.
  if (status === 403) {
    return Searching.refused(
      "Exa's free search doesn't answer this machine's network. Tell the user to set EXA_API_KEY, BRAVE_API_KEY or SEARXNG_URL.",
    );
  }

  return status === 401
    ? Searching.refused(
        "Exa's free search asks goodbots to sign in. Tell the user to set EXA_API_KEY, BRAVE_API_KEY or SEARXNG_URL.",
      )
    : Searching.unavailable;
};

/** `line` without `label` before it, when it starts with it; `N/A` is the server's word for none. */
const labelled = (line: string | undefined, label: string) => {
  const found = line?.startsWith(`${label}:`) === true ? line.slice(label.length + 1).trim() : "";

  return found === "" || found === "N/A" ? undefined : found;
};

/**
 * The results in the server's text: one block for each, whose first three lines are its title, its address and its
 * day, with the passages that match after them. The text is the web's, so each line is read by its place: a title
 * that holds a line of its own, such as a second address, moves the others, and the block is left out.
 */
const hitsIn = (text: string) =>
  Searching.hits(
    Array.map(text.split(/\n\n---\n\n(?=Title: )/), (block) => {
      const lines = block.split("\n");
      const from = lines.findIndex((line, at) => at > 2 && /^(?:Highlights|Text):/.test(line));

      return {
        title: labelled(lines[0], "Title"),
        // With the line of its day right after it, as the server writes them.
        url: lines[2]?.startsWith("Published:") === true ? labelled(lines[1], "URL") : undefined,
        snippet:
          from === -1
            ? ""
            : Array.join(lines.slice(from), " ")
                .replace(/^(?:Highlights|Text):/, "")
                .replaceAll(/\s+/g, " ")
                .trim(),
        published: labelled(lines[2], "Published"),
      };
    }),
  );

/** Reads the server's answer, which comes as JSON or as one event of a stream. */
const read = (response: HttpClientResponse.HttpClientResponse) =>
  Effect.gen(function* () {
    const body = yield* Effect.mapError(response.text, () => Searching.unavailable);

    const events = Array.filterMap(body.split(/\r?\n/), (line) =>
      line.startsWith("data:") ? Result.succeed(line.slice(5)) : Result.failVoid,
    );

    const reply = Array.findFirst(
      Array.filterMap([body, ...events], (text) =>
        Result.fromOption(replyOf(text), () => undefined),
      ),
      ({ error, result }) => error !== undefined || result !== undefined,
    );

    if (Option.isNone(reply)) {
      return yield* Searching.unavailable;
    }

    const { error, result } = reply.value;

    // The server may put a notice before the results, as a part of its own.
    const text = Array.join(
      Array.filterMap(result?.content ?? [], (part) =>
        part.text === undefined ? Result.failVoid : Result.succeed(part.text),
      ),
      "\n\n---\n\n",
    );

    // A tool that failed answers with 200: for a free search, mostly its limit.
    if (result === undefined || result.isError === true) {
      return yield* /rate limit/i.test(`${error?.message ?? ""}${text}`)
        ? spent
        : Searching.unavailable;
    }

    return hitsIn(text);
  });

/** What the searcher is called, wherever goodbots names it: nobody set it up, so it says what it is. */
export const name = "Exa (free, no key)";

/**
 * Exa's search without a key, through its MCP server at `server`: each result's title, address, day and the
 * passages that match the query. Exa limits it for each address that asks.
 */
const searcher = (client: HttpClient.HttpClient, server: string): Search.Interface => ({
  name,
  search: (query, limit) =>
    Searching.ask({
      name,
      client,
      limit,
      request: HttpClientRequest.post(server).pipe(
        HttpClientRequest.setHeader("accept", "application/json, text/event-stream"),
        HttpClientRequest.bodyJsonUnsafe({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "web_search_exa", arguments: { query, numResults: limit } },
        }),
      ),
      read,
      failure: failureOf,
    }),
});

/** Search with Exa without a key. Its server is asked at `server`. */
export const layer = (server = address) => Searching.layer((client) => searcher(client, server));

export * as ExaFree from "./exa-free.ts";
