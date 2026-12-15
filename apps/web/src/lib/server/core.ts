import { BunFileSystem, BunPath } from "@effect/platform-bun";
import { Approvals } from "@goodbots/core/approvals";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { Steps } from "@goodbots/core/steps";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { WorkspaceAgents } from "@goodbots/workspace/agents";
import { Config, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { ProviderModels } from "@goodbots/models/provider-models";

const Database = SqliteDatabase.layerConfig({
  filename: Config.String("GOODBOTS_DATABASE").pipe(Config.withDefault("data/goodbots.sqlite")),
});

const Workspace = WorkspaceAgents.layerConfig({
  folder: Config.String("GOODBOTS_WORKSPACE").pipe(Config.withDefault("workspace")),
});

/** Every core service the web app calls, on SQLite, the workspace folder and the model. Each layer reads its own config. */
export const layer = Threads.layer.pipe(
  Layer.provide(Steps.layer),
  Layer.provideMerge(Approvals.layer),
  Layer.provideMerge(Projects.layer),
  Layer.provideMerge(Workspace),
  Layer.provide([Database, ProviderModels.layer, layerWebCrypto]),
  Layer.provide([BunFileSystem.layer, BunPath.layer]),
);

export * as Core from "./core.ts";
