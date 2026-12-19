import { Config, Effect, Layer, Path } from "effect";
import { WorkspaceAgents } from "./agents.ts";
import { WorkspaceFolder } from "./folder.ts";
import { WorkspaceHistory } from "./history.ts";
import { WorkspaceSettings } from "./settings.ts";

export interface Options {
  /** The workspace folder, made when it doesn't exist. */
  readonly folder: string;
}

/** Every core port the workspace answers, on one folder that is ready, its history open, before anything reads it. */
export const layer = ({ folder }: Options) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const options = { folder: path.resolve(folder) };

      return WorkspaceAgents.layer(options).pipe(
        Layer.merge(WorkspaceSettings.layer(options)),
        Layer.provideMerge(WorkspaceHistory.layer(options)),
        Layer.provide(WorkspaceFolder.layer(options)),
        // Logged here, since what prints a defect can leave its message out.
        Layer.tapError((error) => Effect.logError(`Can't open the workspace: ${error.message}`)),
        Layer.orDie,
      );
    }),
  );

/** `layer`, with its options read from config. */
export const layerConfig = (options: Config.Wrap<Options>) =>
  Layer.unwrap(
    Effect.gen(function* () {
      return layer(yield* Config.unwrap(options));
    }),
  );

export * as GitWorkspace from "./workspace.ts";
