import type { OpenAiClient } from "@effect/ai-openai-compat";
import type { OpenRouterClient } from "@effect/ai-openrouter";
import { Array, Effect, Option, Predicate, Schema, Stream, String } from "effect";
import { AiError, LanguageModel } from "effect/ai";

/** What a provider says went wrong, only as far as goodbots reads it. `code` is an HTTP status or a name. */
const Reported = Schema.Struct({
  code: Schema.optional(Schema.NullOr(Schema.Union([Schema.Finite, Schema.String]))),
  type: Schema.optional(Schema.NullOr(Schema.String)),
  message: Schema.optional(Schema.NullOr(Schema.String)),
});

const readReported = Schema.decodeUnknownOption(Reported);

/** The HTTP status of each error a provider names; any other name is the provider's own fault. */
const statuses = new Map([
  ["invalid_request_error", 400],
  ["context_length_exceeded", 400],
  ["invalid_prompt", 400],
  ["authentication_error", 401],
  ["invalid_api_key", 401],
  ["permission_error", 403],
  ["rate_limit_error", 429],
  ["rate_limit_exceeded", 429],
]);

/** The error a provider reported once its reply had begun, as if it had refused the request with it. */
const failure = (reported: Option.Option<typeof Reported.Type>) => {
  const { code, type, message } = Option.getOrElse(reported, (): typeof Reported.Type => ({}));

  return AiError.make({
    module: "ProviderModels",
    method: "streamText",
    reason:
      code === "insufficient_quota"
        ? new AiError.QuotaExhaustedError({})
        : AiError.reasonFromHttpStatus({
            // The code says more than the type: OpenAI types a wrong key as an invalid request.
            status: Number(code) || (statuses.get(`${code}`) ?? statuses.get(`${type}`) ?? 500),
            description: message ?? undefined,
          }),
  });
};

/** What a reply that never finished counts as: the provider's own fault. */
const cutShort = failure(Option.some({ message: "The reply was cut short" }));

/**
 * `model`, whose stream fails when its provider does. Effect's adapters give an error that comes once the reply has
 * begun as a part of it, and then end the stream as if the reply were whole, as they do when the connection closes
 * before the reply finished.
 */
export const failing = (model: LanguageModel.LanguageModel) =>
  LanguageModel.LanguageModel.of({
    ...model,
    // SAFETY: the options go to `model` as they came, and its parts come back as they are.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no one function type checks against the overloads.
    streamText: ((options: Parameters<typeof model.streamText>[0]) =>
      Stream.suspend(() => {
        let isFinished = false;

        return model.streamText(options).pipe(
          // A connection that breaks reads as an invalid reply from Effect's client; one from its model is the reply's own.
          Stream.mapError((error) =>
            AiError.isAiError(error) &&
            Schema.is(AiError.InvalidOutputError)(error.reason) &&
            String.endsWith("Client")(error.module)
              ? cutShort
              : error,
          ),
          Stream.tap((part) => {
            isFinished ||= part.type === "finish";

            return part.type === "error"
              ? Effect.fail(failure(readReported(part.error)))
              : part.type === "finish" && part.reason === "error"
                ? Effect.fail(failure(Option.none()))
                : Effect.void;
          }),
          Stream.concat(Stream.suspend(() => (isFinished ? Stream.empty : Stream.fail(cutShort)))),
        );
      })) as LanguageModel.LanguageModel["streamText"],
  });

/** Whether a chunk of a chat completion gives its `finish_reason`. A blank one, as some send with every chunk, isn't one. */
const givesFinish = (
  event: OpenAiClient.CreateResponse200Sse | OpenRouterClient.ChatStreamingResponseChunkData,
) =>
  event !== "[DONE]" &&
  "choices" in event &&
  Array.some(event.choices, (choice) => Boolean(choice.finish_reason));

/** `events`, which only end when their connection breaks once the reply gave its finish: nothing of it is missing. */
const wholeOnceFinished = <Event extends Parameters<typeof givesFinish>[0]>(
  events: Stream.Stream<Event, AiError.AiError>,
) =>
  Stream.suspend(() => {
    let isFinished = false;

    return events.pipe(
      Stream.tap((event) =>
        Effect.sync(() => {
          isFinished ||= givesFinish(event);
        }),
      ),
      Stream.catch((error) => (isFinished ? Stream.empty : Stream.fail(error))),
    );
  });

/** `client`, whose finished reply stays whole when its connection breaks. */
export const wholeClient = (client: OpenRouterClient.Service): OpenRouterClient.Service => ({
  ...client,
  createChatCompletionStream: (options) =>
    Effect.map(client.createChatCompletionStream(options), ([response, events]) => [
      response,
      wholeOnceFinished(events),
    ]),
});

/**
 * `client`, whose stream fails on a chunk with an `error`, which the adapter for compatible servers drops. The adapter
 * finishes a reply only at `[DONE]`, which some servers never send: a reply that gave its `finish_reason` gets one.
 */
export const failingClient = (client: OpenAiClient.Service): OpenAiClient.Service => ({
  ...client,
  createResponseStream: (payload) =>
    Effect.map(client.createResponseStream(payload), ([response, events]) => {
      let owesDone = false;

      const failing = Stream.tap(wholeOnceFinished(events), (event) => {
        if (event === "[DONE]") {
          owesDone = false;
        } else {
          owesDone ||= givesFinish(event);
        }

        // A chunk that is only an error comes as unknown `data`; some servers add it to an ordinary chunk.
        const chunk = Predicate.hasProperty(event, "data") ? event.data : event;

        if (!Predicate.hasProperty(chunk, "error") || Predicate.isNullish(chunk.error)) {
          return Effect.void;
        }

        const { error } = chunk;

        return Effect.fail(
          failure(readReported(Predicate.isString(error) ? { message: error } : error)),
        );
      });

      return [
        response,
        Stream.concat(
          failing,
          Stream.suspend(() => (owesDone ? Stream.make("[DONE]" as const) : Stream.empty)),
        ),
      ];
    }),
});

export * as ProviderError from "./provider-error.ts";
