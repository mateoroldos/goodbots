import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { WorkspaceAgents } from "@goodbots/workspace/agents";
import { Config, Layer, Option } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { HttpRouter } from "effect/http";
import { ApiHttp } from "./http/api.ts";
import { Incidents } from "./http/incidents.ts";
import { OriginGuard } from "./http/origin-guard.ts";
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

const port = Config.Port("GOODBOTS_PORT").pipe(Config.withDefault(4321));

const hostname = Config.String("GOODBOTS_HOST").pipe(Config.withDefault("127.0.0.1"));

const Http = BunHttpServer.layerConfig({ port, hostname });

/** In development the web app's own server proxies `/api`, so its page is an origin too. */
const devOrigin = Config.option(Config.String("GOODBOTS_DEV_ORIGIN"));

/** Browsers reach goodbots at the address it listens on; on loopback, `localhost` too. */
const Guard = OriginGuard.layerConfig({
  origins: Config.map(
    Config.all({ port, hostname, devOrigin }),
    ({ port, hostname, devOrigin }) => [
      ...(hostname === "127.0.0.1"
        ? [`http://127.0.0.1:${port}`, `http://localhost:${port}`]
        : [`http://${hostname}:${port}`]),
      ...Option.toArray(devOrigin),
    ],
  ),
});

HttpRouter.serve(Layer.mergeAll(ApiHttp.layer, Guard, Incidents.layer)).pipe(
  Layer.provide(Core),
  Layer.provide([Http, layerWebCrypto]),
  Layer.launch,
  BunRuntime.runMain,
);
