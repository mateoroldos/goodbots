import type { ThreadId } from "@goodbots/domain/thread";
import { Array, Effect } from "effect";
import type { ThreadStore } from "./thread-store.ts";

/** The thread's messages, oldest first, but those a queued turn holds: its agent hasn't read them yet. */
export const messages = Effect.fnUntraced(function* (
  store: ThreadStore.Interface,
  threadId: ThreadId,
) {
  const all = yield* store.history(threadId);
  // Read after the messages, so each one's turn is here.
  const turns = yield* store.turns(threadId);

  return Array.filter(
    all,
    ({ turnId }) => !Array.some(turns, ({ id, status }) => id === turnId && status === "queued"),
  );
});

export * as Begun from "./begun.ts";
