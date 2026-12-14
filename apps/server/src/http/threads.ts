import { Threads } from "@goodbots/core/threads";
import { Api } from "@goodbots/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder, HttpApiError } from "effect/http-api";

/** A turn that failed in the model stays a 503 for the client; the reason goes to the log, not the wire. */
const unavailable = (error: Threads.TurnFailed | Threads.EmptyReply) =>
  Effect.andThen(
    Effect.logWarning("The agent couldn't answer", error),
    Effect.fail(new HttpApiError.ServiceUnavailable({})),
  );

export const layer = HttpApiBuilder.group(
  Api,
  "threads",
  Effect.fn(function* (handlers) {
    const threads = yield* Threads.Service;

    return handlers.handleAll({
      list: () => threads.list,
      start: ({ payload }) => threads.start(payload),
      history: ({ params }) => threads.history(params.threadId),
      send: ({ params, payload }) =>
        threads.send(params.threadId, payload.text).pipe(
          Effect.catchTags({
            "Threads.TurnFailed": unavailable,
            "Threads.EmptyReply": unavailable,
          }),
        ),
    });
  }),
);

export * as ThreadsHttp from "./threads.ts";
