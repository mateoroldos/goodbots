import { Api } from "@goodbots/domain/api";
import { error } from "@sveltejs/kit";
import { Cause, Context, Effect, Exit, Layer, ManagedRuntime, Option } from "effect";
import { FetchHttpClient, HttpClientError } from "effect/http";
import { HttpApiClient } from "effect/http-api";

type Client = HttpApiClient.ForApi<typeof Api>;

/** The typed client for `apps/server`, built once per page load. */
class ApiClient extends Context.Service<ApiClient, Client>()("@goodbots/web/ApiClient") {}

const runtime = ManagedRuntime.make(
  Layer.effect(ApiClient, HttpApiClient.make(Api, { baseUrl: globalThis.location.origin })).pipe(
    Layer.provide(FetchHttpClient.layer),
  ),
);

/**
 * For `load`: resolves to the data, or fails the navigation into the error page with `explain`'s words.
 * Catch the errors a page handles first.
 */
export const fetchData = <A, E extends { readonly _tag: string }>(
  use: (api: Client) => Effect.Effect<A, E>,
) =>
  runtime.runPromiseExit(Effect.flatMap(ApiClient, use)).then(
    Exit.match({
      onSuccess: (data) => data,
      onFailure: (cause) => error(500, explain(cause, {})),
    }),
  );

/** For actions: resolves to the Exit, so the page can say exactly what went wrong. */
export const act = <A, E>(use: (api: Client) => Effect.Effect<A, E>) =>
  runtime.runPromiseExit(Effect.flatMap(ApiClient, use));

/** The id a 500 carries, so you can find what broke in the server's log. */
const incidentOf = (error: { readonly _tag: string }) =>
  HttpClientError.isHttpClientError(error)
    ? Option.fromNullishOr(error.response?.headers["x-incident-id"])
    : Option.none();

/**
 * What to tell you when an action fails: the endpoint's own errors by tag, then a server
 * incident by its id; anything else means the server is unreachable.
 */
export const explain = <Tag extends string>(
  cause: Cause.Cause<{ readonly _tag: Tag }>,
  messages: { readonly [Key in Tag]?: string },
) => {
  const error = Cause.findErrorOption(cause);

  const known = Option.flatMap(error, ({ _tag }) => Option.fromNullishOr(messages[_tag]));

  const incident = Option.map(
    Option.flatMap(error, incidentOf),
    (incidentId) => `Something broke in goodbots. The server log has it as ${incidentId}.`,
  );

  return Option.getOrElse(
    Option.orElse(known, () => incident),
    () => "Couldn't reach goodbots. Is the server running?",
  );
};
