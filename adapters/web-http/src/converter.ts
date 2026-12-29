import { LimitedWorker } from "@goodbots/worker/limited-worker";
import type { Duration, Scope } from "effect";
import { Effect } from "effect";
import { RpcClient } from "effect/rpc";
import { Conversion } from "./conversion.ts";

/** Why a page didn't convert: what stops any worker, or it nests too deep. */
export type Failure = LimitedWorker.Failure | "deep";

export type Convert = (
  html: string,
  url: string,
) => Effect.Effect<{ readonly content: string; readonly title: string }, Failure>;

/** Converts pages in a worker `spawn` starts, one at a time, each within `limit` and `megabytes` of memory. */
export const make = (
  spawn: () => Worker,
  {
    limit = "5 seconds",
    megabytes = 512,
  }: { readonly limit?: Duration.Input | undefined; readonly megabytes?: number | undefined } = {},
): Effect.Effect<Convert, never, Scope.Scope> =>
  Effect.gen(function* () {
    const run = yield* LimitedWorker.make({
      spawn,
      client: RpcClient.make(Conversion.group),
      does: "converts pages",
      limit,
      megabytes,
    });

    return (html, url) =>
      run((client) => client.Convert({ html, url })).pipe(
        Effect.catchTag("TooDeep", () => Effect.fail("deep" as const)),
      );
  });

export * as Converter from "./converter.ts";
