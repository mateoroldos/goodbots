import type { ModelNotFound } from "@goodbots/domain/agent";
import type { Array, Effect, Layer } from "effect";
import { Context } from "effect";
import type { LanguageModel } from "effect/ai";

/** The models agents think with. Core knows a model only by its name; the adapter knows the providers. */
export interface Interface {
  /**
   * The models named `provider/model`, in the order to try them; goodbots' default ones when an agent names none.
   */
  readonly chain: (
    models: ReadonlyArray<string>,
  ) => Array.NonEmptyReadonlyArray<Layer.Layer<LanguageModel.LanguageModel, ModelNotFound>>;

  /**
   * The most tokens a prompt can hold for whichever model in `chain(models)` answers: the smallest of their context
   * windows. A model whose provider doesn't say counts as the adapter assumes.
   */
  readonly window: (models: ReadonlyArray<string>) => Effect.Effect<number>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Models") {}

export * as Models from "./models.ts";
