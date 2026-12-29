import { FileContent } from "@goodbots/domain/file";
import type { AllGiven } from "@goodbots/domain/given";
import type { Message } from "@goodbots/domain/message";
import type { Origins } from "@goodbots/domain/origin";
import { Origin } from "@goodbots/domain/origin";
import type { Thread } from "@goodbots/domain/thread";
import { Array, Effect, Option, Result, Schema } from "effect";
import { Begun } from "../threads/begun.ts";
import { Results } from "../threads/results.ts";
import type { ThreadStore } from "../threads/thread-store.ts";
import { WebTools } from "./web-tools.ts";

/** A page read's params, when they are what the page tool takes. */
const pageOf = Schema.decodeUnknownOption(WebTools.WebFetch.parametersSchema);

/** The outside text one message brought: in the files you sent with it, or in what a step read. A step holds a call and its result together. */
const inMessage = ({ parts }: Message) =>
  Array.filterMap(parts, (part): Result.Result<Origin, void> => {
    // What you say yourself isn't outside text, like what you write.
    if (part.type === "file" && FileContent.guards.VoiceNote(part.content)) {
      return Result.failVoid;
    }

    if (part.type === "file") {
      return Result.succeed(Origin.cases.File.make({ fileId: part.fileId, name: part.name }));
    }

    // ReadResult and ReadFile repeat what the thread holds, which has its own origin.
    if (part.type !== "tool-result" || part.readOutside !== true || Results.readsAgain(part.name)) {
      return Result.failVoid;
    }

    const page =
      part.name === WebTools.WebFetch.name && !part.isFailure
        ? Array.findFirst(parts, (call) => call.type === "tool-call" && call.id === part.id).pipe(
            Option.flatMap((call) =>
              call.type === "tool-call" ? pageOf(call.params) : Option.none(),
            ),
          )
        : Option.none();

    return Result.succeed(
      Option.match(page, {
        onNone: () => Origin.cases.Tool.make({ name: part.name }),
        onSome: ({ url }) => Origin.cases.Page.make({ url }),
      }),
    );
  });

/** The items, each once, the first first. None when there are none. */
const each = <Item>(items: ReadonlyArray<Item>) => {
  const all = Array.dedupe(items);

  return Array.isReadonlyArrayNonEmpty(all) ? all : undefined;
};

/** The outside text a thread's own messages brought. */
export const readBy = (history: ReadonlyArray<Message>): Origins | undefined =>
  each(Array.flatMap(history, inMessage));

/** The memories and statuses a thread was given with outside text behind them. */
export const givenTo = (history: ReadonlyArray<Message>): AllGiven | undefined =>
  each(
    Array.flatMap(history, ({ parts }) =>
      Array.flatMap(parts, (part) => (part.type === "context" ? (part.given ?? []) : [])),
    ),
  );

/** The most origins one text keeps: each thread passes on what it was given with its own, so they would only grow. */
export const most = 20;

/**
 * The outside text a thread holds, the latest first: what it read, then what is behind what it was given, which is in
 * that order already. It can carry someone else's instructions, so a thread that holds any is marked. Takes the whole
 * history as stored: a thread never loses this mark, as a summary carries on what the text said.
 */
export const of = (history: ReadonlyArray<Message>): Origins | undefined => {
  const latest = Array.dedupe([
    ...Array.reverse(Array.flatMap(history, inMessage)),
    ...Array.flatMap(Array.reverse(givenTo(history) ?? []), ({ origins }) => origins),
  ]);

  return each(Array.take(latest, most));
};

/**
 * The outside text `thread` holds: what an agent writes there may repeat it. Every tool that keeps a text for other
 * threads stores this with it.
 */
export const ofThread = (store: ThreadStore.Interface, { id }: Thread) =>
  Begun.messages(store, id).pipe(Effect.orDie, Effect.map(of));

export * as OutsideOrigins from "./origins.ts";
