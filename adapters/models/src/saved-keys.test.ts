import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ProviderKeys } from "@goodbots/core/provider-keys";
import { KeyInEnvironment, KeyStanding } from "@goodbots/domain/provider";
import { Config, ConfigProvider, Effect, FileSystem, Layer, Redacted } from "effect";
import { SavedKeys } from "./saved-keys.ts";

const key = Redacted.make("sk-placeholder-not-a-key");

/** Runs `run` for a goodbots that starts with `environment` and has its secrets in `folder`. */
const keysIn = <A, E>(
  folder: string,
  environment: Record<string, string>,
  run: (keys: ProviderKeys.Interface) => Effect.Effect<A, E>,
) =>
  ProviderKeys.Service.use(run).pipe(
    Effect.provide(
      SavedKeys.layerConfig({ secrets: Config.succeed(folder) }).pipe(
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(environment))),
      ),
    ),
  );

it.layer(BunServices.layer)("saved keys", (it) => {
  it.effect("saves a key only you can read, shows its end alone, and deletes it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = `${yield* fileSystem.makeTempDirectoryScoped()}/secrets`;
      const file = `${folder}/ANTHROPIC_API_KEY`;

      const standings = yield* keysIn(folder, {}, (keys) =>
        Effect.gen(function* () {
          const before = yield* keys.standing("anthropic");

          yield* keys.save("anthropic", key);

          const { mode } = yield* Effect.orDie(fileSystem.stat(file));
          const saved = yield* keys.standing("anthropic");

          yield* keys.remove("anthropic");

          return { before, mode: mode & 0o777, saved, after: yield* keys.standing("anthropic") };
        }),
      );

      assert.deepStrictEqual(standings, {
        before: KeyStanding.cases.Missing.make({}),
        mode: 0o600,
        saved: KeyStanding.cases.Saved.make({ ending: "-key" }),
        after: KeyStanding.cases.Missing.make({}),
      });
    }),
  );

  it.effect("saves none over the environment's, also when the file holds the same", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* fileSystem.makeTempDirectoryScoped();
      const same = "sk-another-placeholder";

      yield* fileSystem.writeFileString(`${folder}/OPENAI_API_KEY`, same);

      const refused = yield* keysIn(folder, { OPENAI_API_KEY: same }, (keys) =>
        Effect.flip(keys.save("openai", key)),
      );

      assert.deepStrictEqual(refused, new KeyInEnvironment({ name: "OPENAI_API_KEY" }));
      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/OPENAI_API_KEY`), same);
    }),
  );
});
