import type { AgentNotFound, ModelNotFound } from "@goodbots/domain/agent";
import type { ThreadNotFound } from "@goodbots/domain/thread";
import { ThreadId } from "@goodbots/domain/thread";
import { Event } from "@goodbots/domain/turn";
import type { TurnFailure } from "@goodbots/domain/turn";
import { Array, Cause, Duration, Match, Option, Schema } from "effect";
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

/** Whether goodbots itself broke: a defect, or a thread gone mid-turn. */
export const isBug = (cause: Cause.Cause<TurnError>) =>
  Cause.hasDies(cause) ||
  Option.exists(Cause.findErrorOption(cause), ({ _tag }) => _tag === "ThreadNotFound");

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

/**
 * How a server that blames itself, such as Ollama's, says its model takes no pictures. No single word is enough: an
 * outage names its model, which can be called `vision`.
 */
const noPictures = /image input/i;

/**
 * Whether a step with pictures may have failed because its model takes none. Most servers refuse the request without
 * naming why; others blame themselves, but say what for.
 */
export const mayNotSee = (error: TurnFailed | EmptyReply | ThreadNotFound) =>
  Schema.is(TurnFailed)(error) &&
  !overflowed(error) &&
  (Schema.is(AiError.InvalidRequestError)(error.reason) || noPictures.test(error.reason.message));

/** Whether the next model should answer: its provider failed, not a tool, which would fail the next model too. */
export const providerFailed = (error: TurnFailed | EmptyReply | ThreadNotFound) =>
  Schema.is(TurnFailed)(error) && !toolReasons.has(error.reason._tag);

/** How long to wait before each time in a row the models are asked again. */
const waits = Array.map([1, 3, 9], Duration.seconds);

/** The longest a provider may have goodbots wait: past it the turn fails, and you decide. */
const longest = Duration.minutes(1);

/** A step asked for this long ago isn't asked for again: a silent provider holds one ask for five minutes, Bun's limit. */
const tooSlow = Duration.minutes(4);

/**
 * How long to wait before asking the models again for a step, once `error` failed the last of them: none unless its
 * provider was busy, broke or dropped the connection. The models were asked again `waited` times, and `took` this long
 * since they were first asked.
 */
export const waitAfter = (
  error: TurnError,
  { waited, took }: { readonly waited: number; readonly took: Duration.Duration },
) => {
  if (
    !Schema.is(TurnFailed)(error) ||
    !error.reason.isRetryable ||
    providerFailure(error.reason) === "refused" ||
    Duration.isGreaterThanOrEqualTo(took, tooSlow)
  ) {
    return Option.none();
  }

  const asked = Schema.is(AiError.RateLimitError)(error.reason)
    ? error.reason.retryAfter
    : undefined;

  return Array.get(waits, waited).pipe(
    Option.map((wait) => Duration.max(wait, asked ?? Duration.zero)),
    Option.filter(Duration.isLessThanOrEqualTo(longest)),
  );
};

export * as Failures from "./failures.ts";
