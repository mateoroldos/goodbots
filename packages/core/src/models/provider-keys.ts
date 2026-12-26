import type { KeyedProvider, KeyInEnvironment, KeyStanding } from "@goodbots/domain/provider";
import type { Effect, Redacted } from "effect";
import { Context } from "effect";

/** The keys of the model providers, each a file only you can read, or set where goodbots starts. */
export interface Interface {
  readonly standing: (provider: KeyedProvider) => Effect.Effect<KeyStanding>;
  /** Saves `key` in place of the one saved before. What asks next uses it. */
  readonly save: (
    provider: KeyedProvider,
    key: Redacted.Redacted,
  ) => Effect.Effect<void, KeyInEnvironment>;
  /** Deletes the saved key. The provider still knows it. */
  readonly remove: (provider: KeyedProvider) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ProviderKeys") {}

export * as ProviderKeys from "./provider-keys.ts";
