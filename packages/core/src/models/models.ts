import type { ModelNotFound } from "@goodbots/domain/agent";
import type { Layer, Option } from "effect";
import { Context } from "effect";
import type { LanguageModel } from "effect/ai";

/** The models agents think with. Core knows a model only by its name; the adapter knows the providers. */
export interface Interface {
  /** The model named `provider/model`, or goodbots' default when an agent names none. */
  readonly layer: (
    model: Option.Option<string>,
  ) => Layer.Layer<LanguageModel.LanguageModel, ModelNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Models") {}

export * as Models from "./models.ts";
