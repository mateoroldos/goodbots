import type { Policy } from "@goodbots/domain/rule";
import type { ThreadId } from "@goodbots/domain/thread";
import { Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { Results } from "../threads/results.ts";
import { ThreadStore } from "../threads/thread-store.ts";
import { ToolRules } from "./tool-rules.ts";

class ResultNotFound extends Schema.TaggedError<
  ResultNotFound,
  { readonly brand: unique symbol }
>()("ResultNotFound", { result: Schema.String }) {}

export const ReadResult = Tool.make("ReadResult", {
  description:
    "Reads on in an earlier tool result of this thread that was too long to show whole. The note in a shortened result gives the values to pass. Answers up to 20,000 characters, then says where to read on from.",
  parameters: Schema.Struct({
    result: Schema.String,
    from: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  success: Schema.String,
  failure: ResultNotFound,
  failureMode: "return",
  // It opens only its own thread, but what it reads may have come from outside, so it counts as reading there.
})
  .annotate(Tool.Readonly, true)
  .annotate(ToolRules.ServesOthers, true);

/** The tools for reading a thread's stored results, as its agent may use them under `policy`. */
export const toolkit = (policy: Policy) => Toolkit.make(ToolRules.apply(ReadResult, policy));

/** Runs them on `threadId`'s results only. */
export const handlers = (threadId: ThreadId) =>
  Toolkit.make(ReadResult).toLayer(
    Effect.gen(function* () {
      const store = yield* ThreadStore.Service;

      return {
        ReadResult: Effect.fn("ResultTools.read")(function* ({ result, from }) {
          const history = yield* store.history(threadId).pipe(Effect.orDie);

          return yield* Effect.fromOption(Results.page(history, result, from)).pipe(
            Effect.mapError(() => new ResultNotFound({ result })),
          );
        }),
      };
    }),
  );

export * as ResultTools from "./result-tools.ts";
