import { Config, ConfigProvider, Effect } from "effect";

export const folder = Config.String("GOODBOTS_SECRETS").pipe(Config.withDefault("data/secrets"));

/**
 * Config from the environment, else from the file of that name in the secrets folder, read each time it is asked for:
 * a key saved while goodbots runs is there for whatever asks next.
 */
export const layer = folder.pipe(
  Effect.flatMap((rootPath) => ConfigProvider.fromDir({ rootPath })),
  ConfigProvider.layerAdd,
);

export * as Secrets from "./secrets.ts";
