import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { WorkspaceAgents } from "@goodbots/workspace/agents";
import { Config, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { HttpRouter } from "effect/http";
import { ApiHttp } from "./http/api.ts";
import { Model } from "./model.ts";

const Database = SqliteDatabase.layerConfig({
  filename: Config.String("GOODBOTS_DATABASE").pipe(Config.withDefault("data/goodbots.sqlite")),
});

const Workspace = WorkspaceAgents.layerConfig({
  folder: Config.String("GOODBOTS_WORKSPACE").pipe(Config.withDefault("workspace")),
});

const Core = Layer.mergeAll(Threads.layer, Projects.layer).pipe(
  Layer.provideMerge(Workspace),
  Layer.provide([Database, Model.layer]),
);

const Http = BunHttpServer.layerConfig({
  port: Config.Port("GOODBOTS_PORT").pipe(Config.withDefault(4321)),
  hostname: Config.String("GOODBOTS_HOST").pipe(Config.withDefault("127.0.0.1")),
});

HttpRouter.serve(ApiHttp.layer).pipe(
  Layer.provide(Core),
  Layer.provide([Http, layerWebCrypto]),
  Layer.launch,
  BunRuntime.runMain,
);
