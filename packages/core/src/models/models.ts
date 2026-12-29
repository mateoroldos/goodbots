import type { ModelNotFound } from "@goodbots/domain/agent";
import type { Array, Effect, Layer, Option, Redacted } from "effect";
import { Context, Data } from "effect";
import type { LanguageModel } from "effect/ai";
import type { FileReader } from "../files/file-reader.ts";

/** A model didn't write out a recording. */
export class NotTranscribed extends Data.TaggedError("NotTranscribed")<{
  /** For the log. */
  readonly why: string;
}> {}

/** The models agents think with. Core knows a model only by its name; the adapter knows the providers. */
export interface Interface {
  /** The models named `provider/model`, in the order to try them. */
  readonly chain: (
    models: Array.NonEmptyReadonlyArray<string>,
  ) => Array.NonEmptyReadonlyArray<Layer.Layer<LanguageModel.LanguageModel, ModelNotFound>>;

  /** `model`, asked with `key` in place of the one goodbots has for its provider. */
  readonly withKey: (
    model: string,
    key: Redacted.Redacted,
  ) => Layer.Layer<LanguageModel.LanguageModel, ModelNotFound>;

  /**
   * The most tokens a prompt can hold for whichever model in `chain(models)` answers: the smallest of their context
   * windows. A model whose provider doesn't say counts as the adapter assumes.
   */
  readonly window: (models: Array.NonEmptyReadonlyArray<string>) => Effect.Effect<number>;

  /** Whether `model` can be shown pictures, as far as its provider says: one that doesn't say counts as able to. */
  readonly sees: (model: string) => Effect.Effect<boolean>;

  /** What is said in `recording`, as `model` writes it out. */
  readonly transcribe: (
    model: string,
    recording: FileReader.Recording,
  ) => Effect.Effect<string, NotTranscribed>;

  /** The host that answers as `openai`, and gets its key, when it isn't OpenAI's own. */
  readonly ownServer: Effect.Effect<Option.Option<string>>;

  /** Whether goodbots has what the model's provider asks for: a key or a sign-in, right or wrong. Asks no provider. */
  readonly isSetUp: (model: string) => Effect.Effect<boolean>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Models") {}

export * as Models from "./models.ts";
