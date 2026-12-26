import { DeviceLinks } from "@goodbots/core/device-links";
import { Config, Effect, FileSystem, Layer, Path } from "effect";

/** The database's own setting, as the folder of links is beside it. */
export const database = Config.String("GOODBOTS_DATABASE").pipe(
  Config.withDefault("data/goodbots.sqlite"),
);

/** Where the links that sign a browser in are, and the address to open them at. */
export const folder = Effect.gen(function* () {
  const path = yield* Path.Path;

  return path.resolve(path.dirname(yield* database), "sign-in");
});

/** The links, wherever this process runs. */
export const links = Layer.unwrap(Effect.map(folder, DeviceLinks.layer));

const addressFile = Effect.gen(function* () {
  const path = yield* Path.Path;

  return path.join(yield* folder, "address");
});

/** The address of the goodbots that runs on this folder, or ran there last. */
export const address = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;

  return yield* fileSystem.readFileString(yield* addressFile);
});

/** Says at which address you open this goodbots, for the command that makes a link. */
export const announced = (origin: string) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      yield* fileSystem.writeFileString(yield* addressFile, origin);
    }),
  );

export * as SignInFolder from "./sign-in-folder.ts";
