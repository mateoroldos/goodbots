import { Models } from "@goodbots/core/models";
import { ModelNotFound } from "@goodbots/domain/agent";
import { Array, Context, Effect, Layer, Ref, Stream, String } from "effect";
import type { AiError, Prompt } from "effect/ai";
import { LanguageModel } from "effect/ai";

export interface Interface {
  /** Every prompt the model was sent, in order, recorded when each call starts. */
  readonly prompts: Effect.Effect<ReadonlyArray<Prompt.Prompt>>;
  /** Each model a turn tried, in order: its agent's, or `default`. */
  readonly models: Effect.Effect<ReadonlyArray<string>>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/testing/ScriptedModel",
) {}

/**
 * Models that all stream each call the next reply in the script. Running out of replies is a defect. A model whose
 * provider is `nowhere` is one goodbots doesn't know.
 */
export const layer = (replies: ReadonlyArray<Effect.Effect<string, AiError.AiError>>) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const state = yield* Ref.make({ replies, prompts: Array.empty<Prompt.Prompt>() });
      const asked = yield* Ref.make(Array.empty<string>());

      const take = (prompt: Prompt.Prompt) =>
        Ref.modify(state, ({ replies: [next, ...rest], prompts }) => [
          next,
          { replies: rest, prompts: [...prompts, prompt] },
        ]).pipe(Effect.flatMap((next) => next ?? Effect.die("The script ran out of replies")));

      // Streams each reply a word at a time, as a provider sends it in pieces.
      const model = yield* LanguageModel.make({
        generateText: () => Effect.die("ScriptedModel only streams"),
        streamText: (options) =>
          Stream.unwrap(
            Effect.map(take(options.prompt), (text) =>
              Stream.fromIterable([
                { type: "text-start" as const, id: "reply" },
                ...Array.map(
                  Array.filter(String.split(text, /(?<=\s)/), (word) => word !== ""),
                  (delta) => ({ type: "text-delta" as const, id: "reply", delta }),
                ),
                { type: "text-end" as const, id: "reply" },
              ]),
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
        chain: (names) =>
          Array.map(Array.isReadonlyArrayNonEmpty(names) ? names : Array.of("default"), layer),
      });

      return Context.make(Models.Service, models).pipe(
        Context.add(Service, {
          prompts: Effect.map(Ref.get(state), ({ prompts }) => prompts),
          models: Ref.get(asked),
        }),
      );
    }),
  );

export * as ScriptedModel from "./scripted-model.ts";
