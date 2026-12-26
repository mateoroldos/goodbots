import { ProviderKeys } from "@goodbots/core/provider-keys";
import type { KeyedProvider } from "@goodbots/domain/provider";
import { KeyInEnvironment, KeyStanding } from "@goodbots/domain/provider";
import {
  Config,
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Redacted,
  Semaphore,
  String,
} from "effect";

/** The variable each provider's key is read from, which is its file's name too. */
export const variables: Readonly<Record<KeyedProvider, string>> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

/** How much of a key tells it from another, and tells nobody the key. */
const shown = 4;

/**
 * The keys saved in the folder `secrets`. The config it is given is the environment alone: what reads a key to use it
 * asks the environment first, then these files.
 */
export const layerConfig = (options: { readonly secrets: Config.Config<string> }) =>
  Layer.effect(
    ProviderKeys.Service,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const environment = yield* ConfigProvider.ConfigProvider;
      const folder = path.resolve(yield* options.secrets);
      const oneAtATime = Semaphore.withPermit(yield* Semaphore.make(1));

      const fileOf = (provider: KeyedProvider) => path.join(folder, variables[provider]);

      const standing = Effect.fnUntraced(function* (provider: KeyedProvider) {
        const name = variables[provider];

        const set = yield* Config.option(Config.Redacted(name)).pipe(
          Effect.orElseSucceed(() => Option.none()),
          Effect.provideService(ConfigProvider.ConfigProvider, environment),
        );

        if (Option.isSome(set)) {
          return KeyStanding.cases.InEnvironment.make({ name });
        }

        const saved = yield* Effect.option(fileSystem.readFileString(fileOf(provider)));

        return Option.match(Option.filter(Option.map(saved, String.trim), String.isNonEmpty), {
          onNone: () => KeyStanding.cases.Missing.make({}),
          onSome: (key) => KeyStanding.cases.Saved.make({ ending: key.slice(-shown) }),
        });
      });

      /** Written whole to a file beside it, then renamed over it, so a crash never leaves half a key. */
      const write = Effect.fnUntraced(function* (file: string, key: Redacted.Redacted) {
        const next = `${file}.next`;

        yield* fileSystem.makeDirectory(folder, { recursive: true, mode: 0o700 });
        yield* fileSystem.remove(next, { force: true });
        yield* fileSystem.writeFileString(next, Redacted.value(key), { mode: 0o600 });
        yield* fileSystem.rename(next, file);
      }, Effect.orDie);

      const save = Effect.fn("SavedKeys.save")(function* (
        provider: KeyedProvider,
        key: Redacted.Redacted,
      ) {
        if (KeyStanding.guards.InEnvironment(yield* standing(provider))) {
          return yield* new KeyInEnvironment({ name: variables[provider] });
        }

        yield* write(fileOf(provider), key);
      }, oneAtATime);

      const remove = Effect.fn("SavedKeys.remove")(
        (provider: KeyedProvider) =>
          Effect.orDie(fileSystem.remove(fileOf(provider), { force: true })),
        oneAtATime,
      );

      return ProviderKeys.Service.of({ standing, save, remove });
    }),
  );

export * as SavedKeys from "./saved-keys.ts";
