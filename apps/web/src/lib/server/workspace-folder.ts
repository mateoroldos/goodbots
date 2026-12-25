import { OwnTools } from "@goodbots/own-tools/own-tools";
import { Config, Effect, Path } from "effect";
import { Secrets } from "./secrets.ts";

export const location = Config.String("GOODBOTS_WORKSPACE").pipe(
  Config.withDefault("data/workspace"),
);

/** The tools you wrote, in the workspace's `tools/`. */
export const ownTools = Effect.gen(function* () {
  const path = yield* Path.Path;

  return yield* OwnTools.make({
    folder: path.resolve(yield* location, "tools"),
    secretsFolder: path.resolve(yield* Secrets.folder),
  });
});

export * as WorkspaceFolder from "./workspace-folder.ts";
