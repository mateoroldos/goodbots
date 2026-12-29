import { FileId } from "@goodbots/domain/file";
import type { Policy } from "@goodbots/domain/rule";
import type { ThreadId } from "@goodbots/domain/thread";
import { Effect, Predicate, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { FileStore } from "../files/file-store.ts";
import { Results } from "../threads/results.ts";
import { ThreadStore } from "../threads/thread-store.ts";
import { OutsideText } from "./outside-text.ts";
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

class FileNotReadable extends Schema.TaggedError<
  FileNotReadable,
  { readonly brand: unique symbol }
>()("FileNotReadable", { file: Schema.String, why: Schema.String }) {}

export const ReadFile = Tool.make("ReadFile", {
  description:
    "Reads the text of a file the user sent in this thread, from any place in it. The note after a file gives the values to pass. Answers up to 20,000 characters, then says where to read on from.",
  parameters: Schema.Struct({
    file: Schema.String,
    from: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  success: Schema.String,
  failure: FileNotReadable,
  failureMode: "return",
})
  .annotate(Tool.Readonly, true)
  .annotate(ToolRules.ServesOthers, true);

/** The tools for reading a thread's stored results, as its agent may use them under `policy`. */
export const toolkit = (policy: Policy) => Toolkit.make(ToolRules.apply(ReadResult, policy));

/** The tools for reading a thread's files. */
export const fileToolkit = (policy: Policy) => Toolkit.make(ToolRules.apply(ReadFile, policy));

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

const decodeFileId = Schema.decodeUnknownOption(FileId);

/** Runs them on the files sent in `threadId` only. */
export const fileHandlers = (threadId: ThreadId) =>
  Toolkit.make(ReadFile).toLayer(
    Effect.gen(function* () {
      const store = yield* FileStore.Service;

      return {
        ReadFile: Effect.fn("ResultTools.readFile")(function* ({ file, from }) {
          const why = "This thread holds no such file: it may have been deleted.";

          return yield* Effect.gen(function* () {
            const { id, threadId: sentIn } = yield* Effect.flatMap(
              Effect.fromOption(decodeFileId(file)),
              store.get,
            );

            const text = sentIn === threadId ? yield* store.text(id) : yield* Effect.fail(why);

            return text === ""
              ? yield* Effect.fail("This file has no text.")
              : OutsideText.withoutTokens(Results.filePage(text, id, from));
          }).pipe(
            Effect.mapError(
              (error) =>
                new FileNotReadable({ file, why: Predicate.isString(error) ? error : why }),
            ),
          );
        }),
      };
    }),
  );

export * as ResultTools from "./result-tools.ts";
