import { Models } from "@goodbots/core/models";
import { ModelNotFound } from "@goodbots/domain/agent";
import { Array, Context, Effect, Layer, Predicate, Ref, Stream, String } from "effect";
import type { Prompt, Response } from "effect/ai";
import { AiError, LanguageModel } from "effect/ai";

interface Call {
  readonly tool: string;
  readonly params: unknown;
  readonly id?: string;
}

/** Why a step never finishes, or, for `length`, finishes before the model was done. */
type Cut = AiError.AiErrorReason | "hangs" | "length";

/**
 * What the model answers in one step: text, or calls to tools, with any text it writes first. One call has the id
 * `call-<step>`; of several, each has `call-<step>-<n>`, unless it says its own. A step `cut` streams
 * its text and calls, then its provider fails that way before the step finishes, or `hangs`. One cut by `length` streams its last call once
 * the others have run, then finishes for that reason.
 */
export type Reply =
  | string
  | (Call & { readonly text?: string; readonly cut?: Cut })
  | { readonly text?: string; readonly calls: ReadonlyArray<Call>; readonly cut?: Cut };

export interface Interface {
  /** Every prompt the model was sent, in order, recorded when each call starts. */
  readonly prompts: Effect.Effect<ReadonlyArray<Prompt.Prompt>>;
  /** The names of the tools each call offered, in order. */
  readonly offered: Effect.Effect<ReadonlyArray<ReadonlyArray<string>>>;
  /** Each model a turn tried, in order: its agent's, or `default`. */
  readonly models: Effect.Effect<ReadonlyArray<string>>;
  /** The models each prompt was sized for. */
  readonly sized: Effect.Effect<ReadonlyArray<ReadonlyArray<string>>>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/testing/ScriptedModel",
) {}

/** Why a reply's step never finishes, if it doesn't. */
const cutOf = (reply: Reply) =>
  Predicate.isString(reply) || !("cut" in reply) ? undefined : reply.cut;

/** A reply as a provider streams it: text a word at a time, then the usage, counted in prompt messages and words. */
const streamed = (
  reply: Reply,
  prompt: Prompt.Prompt,
  step: number,
): ReadonlyArray<Response.StreamPartEncoded> => {
  const text = Predicate.isString(reply) ? reply : (reply.text ?? "");
  const words = Array.filter(String.split(text, /(?<=\s)/), (word) => word !== "");

  const written = [
    { type: "text-start" as const, id: "reply" },
    ...Array.map(words, (delta) => ({ type: "text-delta" as const, id: "reply", delta })),
    { type: "text-end" as const, id: "reply" },
  ];

  const finish = {
    type: "finish" as const,
    reason: Predicate.isString(reply) ? ("stop" as const) : ("tool-calls" as const),
    usage: { inputTokens: { total: prompt.content.length }, outputTokens: { total: words.length } },
  };

  return Predicate.isString(reply)
    ? [...written, finish]
    : [
        ...(text === "" ? [] : written),
        ...("calls" in reply
          ? Array.map(reply.calls, ({ tool, params, id }, i) => ({
              type: "tool-call" as const,
              id: id ?? `call-${step}-${i + 1}`,
              name: tool,
              params,
            }))
          : [
              {
                type: "tool-call" as const,
                id: reply.id ?? `call-${step}`,
                name: reply.tool,
                params: reply.params,
              },
            ]),
        ...(cutOf(reply) === undefined ? [finish] : []),
      ];
};

/**
 * The stream of a reply. A cut step streams more after its calls, so their tools start, as a provider's next chunk
 * starts them; its provider fails, or hangs, once they have run.
 */
const streamOf = (reply: Reply, parts: ReadonlyArray<Response.StreamPartEncoded>) => {
  const cut = cutOf(reply);

  if (cut === "length") {
    const [first, late] = Array.splitAt(parts, parts.length - 1);

    return Stream.fromIterable(first).pipe(
      Stream.concat(Stream.make({ type: "text-start" as const, id: "after" })),
      Stream.concat(Stream.fromIterableEffect(Effect.as(Effect.yieldNow, late))),
      Stream.concat(
        Stream.make({
          type: "finish" as const,
          reason: "length" as const,
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        }),
      ),
    );
  }

  return cut === undefined
    ? Stream.fromIterable(parts)
    : Stream.fromIterable(parts).pipe(
        Stream.concat(Stream.make({ type: "text-start" as const, id: "after" })),
        Stream.concat(
          Stream.fromEffect(
            Effect.andThen(
              Effect.yieldNow,
              cut === "hangs"
                ? Effect.never
                : Effect.fail(AiError.make({ module: "test", method: "streamText", reason: cut })),
            ),
          ),
        ),
      );
};

/**
 * Models that all stream each call the next reply in the script. Running out of replies is a defect. A model whose
 * provider is `nowhere` is one goodbots doesn't know. Each that `writesOut` names writes out a recording as its own name. Each holds `window` tokens, a million unless given; a prompt
 * counts one token per message. Their provider says they take pictures, unless `sees` is false.
 */
export const layer = (
  replies: ReadonlyArray<Effect.Effect<Reply, AiError.AiError>>,
  {
    window = 1_000_000,
    sees = true,
    hasKeys = true,
    writesOut = [],
  }: {
    readonly window?: number;
    readonly sees?: boolean;
    /** Whether goodbots has what their providers ask for. */
    readonly hasKeys?: boolean;
    readonly writesOut?: ReadonlyArray<string>;
  } = {},
) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const state = yield* Ref.make({ replies, prompts: Array.empty<Prompt.Prompt>() });
      const tools = yield* Ref.make(Array.empty<ReadonlyArray<string>>());
      const asked = yield* Ref.make(Array.empty<string>());
      const sized = yield* Ref.make(Array.empty<ReadonlyArray<string>>());

      const take = (prompt: Prompt.Prompt) =>
        Ref.modify(state, ({ replies: [next, ...rest], prompts }) => [
          { next, step: prompts.length + 1 },
          { replies: rest, prompts: [...prompts, prompt] },
        ]).pipe(
          Effect.flatMap(({ next, step }) =>
            next === undefined
              ? Effect.die("The script ran out of replies")
              : Effect.map(next, (reply) => streamOf(reply, streamed(reply, prompt, step))),
          ),
        );

      const model = yield* LanguageModel.make({
        generateText: () => Effect.die("ScriptedModel only streams"),
        streamText: (options) =>
          Stream.unwrap(
            Effect.andThen(
              Ref.update(
                tools,
                Array.append(
                  Array.map(options.tools, ({ name }: { readonly name: string }) => name),
                ),
              ),
              take(options.prompt),
            ),
          ),
      });

      const layer = (name: string) =>
        Layer.effect(
          LanguageModel.LanguageModel,
          Effect.andThen(
            Ref.update(asked, Array.append(name)),
            String.startsWith("nowhere/")(name)
              ? Effect.fail(new ModelNotFound({ model: name }))
              : Effect.succeed(model),
          ),
        );

      const models = Models.Service.of({
        isSetUp: () => Effect.succeed(hasKeys),
        chain: (names) => Array.map(names, layer),
        withKey: layer,
        ownServer: Effect.succeedNone,
        sees: () => Effect.succeed(sees),
        transcribe: (name) =>
          Array.contains(writesOut, name)
            ? Effect.succeed(`${name}\n`)
            : Effect.fail(new Models.NotTranscribed({ why: "refused" })),
        window: (names) => Effect.as(Ref.update(sized, Array.append(names)), window),
      });

      return Context.make(Models.Service, models).pipe(
        Context.add(Service, {
          prompts: Effect.map(Ref.get(state), ({ prompts }) => prompts),
          models: Ref.get(asked),
          sized: Ref.get(sized),
          offered: Ref.get(tools),
        }),
      );
    }),
  );

export * as ScriptedModel from "./scripted-model.ts";
