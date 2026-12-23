import type { AgentNotFound, ModelNotFound } from "@goodbots/domain/agent";
import type { ThreadNotFound } from "@goodbots/domain/thread";
import { ThreadId } from "@goodbots/domain/thread";
import { Event } from "@goodbots/domain/turn";
import type { TurnFailure } from "@goodbots/domain/turn";
import { Cause, Match, Option, Schema } from "effect";
import { AiError } from "effect/ai";

export class TurnFailed extends Schema.TaggedError<TurnFailed, { readonly brand: unique symbol }>()(
  "Threads.TurnFailed",
  { threadId: ThreadId, reason: AiError.AiErrorReason },
) {}

/** The agent answered with no text, which a message can't hold. */
export class EmptyReply extends Schema.TaggedError<EmptyReply, { readonly brand: unique symbol }>()(
  "Threads.EmptyReply",
  { threadId: ThreadId },
) {}

/** What can fail a turn. */
export type TurnError = ThreadNotFound | AgentNotFound | ModelNotFound | TurnFailed | EmptyReply;

/** Why the model's provider failed, by the kind of error it gave. */
export const providerFailure = (reason: AiError.AiErrorReason): TurnFailure =>
  Match.value(reason._tag).pipe(
    Match.when("AuthenticationError", () => "signedOut" as const),
    Match.whenOr("RateLimitError", "QuotaExhaustedError", () => "limited" as const),
    Match.whenOr("InternalProviderError", "NetworkError", () => "unreachable" as const),
    Match.orElse(() => "refused" as const),
  );

/** How a failed turn ends: why, with the provider's words when it gave some. A thread gone mid-turn is a bug. */
export const of = (cause: Cause.Cause<TurnError>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => Event.cases.Fail.make({ reason: "bug" }),
    onSome: Match.valueTags({
      "Threads.TurnFailed": ({ reason }) =>
        Event.cases.Fail.make({ reason: providerFailure(reason), detail: reason.message }),
      "Threads.EmptyReply": () => Event.cases.Fail.make({ reason: "emptyReply" }),
      AgentNotFound: () => Event.cases.Fail.make({ reason: "agentMissing" }),
      ModelNotFound: () => Event.cases.Fail.make({ reason: "modelUnknown" }),
      ThreadNotFound: () => Event.cases.Fail.make({ reason: "bug" }),
    }),
  });

/** A tool's own failure, which the next model would meet again. */
const toolReasons: ReadonlySet<string> = new Set([
  "ToolNotFoundError",
  "ToolParameterValidationError",
  "InvalidToolResultError",
  "ToolResultEncodingError",
  "ToolConfigurationError",
  "ToolkitRequiredError",
]);

/** How providers say a prompt holds more than the model does. */
const tooLong =
  /prompt is too long|context limit|context_length_exceeded|maximum context length|context window|too many tokens|exceeds the maximum number of tokens/i;

/** Whether a step failed because its prompt holds more than the model does. */
export const overflowed = (error: TurnFailed | EmptyReply | ThreadNotFound) =>
  Schema.is(TurnFailed)(error) &&
  Schema.is(AiError.InvalidRequestError)(error.reason) &&
  tooLong.test(error.reason.description ?? "");

/** Whether the next model should answer: its provider failed, not a tool, which would fail the next model too. */
export const providerFailed = (error: TurnFailed | EmptyReply | ThreadNotFound) =>
  Schema.is(TurnFailed)(error) && !toolReasons.has(error.reason._tag);

export * as Failures from "./failures.ts";
