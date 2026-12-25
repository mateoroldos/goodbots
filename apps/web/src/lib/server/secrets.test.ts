import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Config, ConfigProvider, Effect, FileSystem, Layer, Option, Redacted } from "effect";
import { Secrets } from "./secrets.ts";

const read = (name: string) =>
  Effect.map(Config.option(Config.Redacted(name)), Option.map(Redacted.value));

it.effect("reads a secret from the environment, else from its file as it is now", () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    const environment = ConfigProvider.layer(
      ConfigProvider.fromEnv({
        env: { GOODBOTS_SECRETS: folder, IN_BOTH: "environment" },
      }),
    );

    yield* files.writeFileString(`${folder}/IN_BOTH`, "file\n");

    yield* Effect.gen(function* () {
      const before = yield* read("SAVED_LATER");

      yield* files.writeFileString(`${folder}/SAVED_LATER`, "sk-placeholder-not-a-key\n");

      assert.deepStrictEqual(
        [before, yield* read("SAVED_LATER"), yield* read("IN_BOTH")],
        [Option.none(), Option.some("sk-placeholder-not-a-key"), Option.some("environment")],
      );
    }).pipe(Effect.provide(Secrets.layer.pipe(Layer.provide(environment))));
  }).pipe(Effect.provide(BunServices.layer)),
);
