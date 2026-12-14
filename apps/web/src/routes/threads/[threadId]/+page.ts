import { error } from "@sveltejs/kit";
import { fetchData } from "#lib/api/client.ts";
import { ThreadId } from "@goodbots/domain/thread";
import { Effect, Option, Schema } from "effect";
import type { PageLoad } from "./$types";

export const load: PageLoad = ({ params, depends }) => {
  depends(`api:thread:${params.threadId}`);

  const found = fetchData((api) =>
    Effect.gen(function* () {
      const threadId = yield* Effect.fromOption(Schema.decodeOption(ThreadId)(params.threadId));
      const messages = yield* api.threads.history({ params: { threadId } });

      return { threadId, messages };
    }).pipe(
      Effect.asSome,
      Effect.catchTags({
        NoSuchElementError: () => Effect.succeedNone,
        ThreadNotFound: () => Effect.succeedNone,
      }),
    ),
  );

  return found.then(Option.getOrElse(() => error(404, "No such thread")));
};
