import { Context, Effect, Layer, Ref, Stream } from "effect";
import type { AiError, Prompt } from "effect/ai";
import { LanguageModel } from "effect/ai";

export interface Interface {
  /** Every prompt the model was sent, in order, recorded when each call starts. */
  readonly prompts: Effect.Effect<ReadonlyArray<Prompt.Prompt>>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/testing/ScriptedModel",
) {}

/** A LanguageModel that answers each call with the next reply in the script. Running out of replies is a defect. */
export const layer = (replies: ReadonlyArray<Effect.Effect<string, AiError.AiError>>) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const state = yield* Ref.make({ replies, prompts: new Array<Prompt.Prompt>() });

      const model = yield* LanguageModel.make({
        generateText: (options) =>
          Ref.modify(state, ({ replies: [next, ...rest], prompts }) => [
            next,
            { replies: rest, prompts: [...prompts, options.prompt] },
          ]).pipe(
            Effect.flatMap((next) => next ?? Effect.die("The script ran out of replies")),
            Effect.map((text) => [{ type: "text" as const, text }]),
          ),
        streamText: () => Stream.die("ScriptedModel does not stream yet"),
      });

      return Context.make(LanguageModel.LanguageModel, model).pipe(
        Context.add(Service, { prompts: Effect.map(Ref.get(state), ({ prompts }) => prompts) }),
      );
    }),
  );

export * as ScriptedModel from "./scripted-model.ts";
