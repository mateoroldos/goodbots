import { BunServices } from "@effect/platform-bun";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Approvals } from "@goodbots/core/approvals";
import { Channels } from "@goodbots/core/channels";
import { History } from "@goodbots/core/history";
import { Memories } from "@goodbots/core/memories";
import { ModelCheck } from "@goodbots/core/model-check";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { SignIns } from "@goodbots/core/sign-ins";
import { Steps } from "@goodbots/core/steps";
import { Toolbox } from "@goodbots/core/toolbox";
import { ToolSource } from "@goodbots/core/tool-source";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { GitWorkspace } from "@goodbots/workspace/workspace";
import { Config, Effect, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { McpConnections } from "@goodbots/mcp-client/connections";
import { ProviderModels } from "@goodbots/models/provider-models";
import { TelegramBot } from "@goodbots/telegram/bot";
import { HttpSearch } from "@goodbots/web-http/http-search";
import { HttpWeb } from "@goodbots/web-http/http-web";
import { WebChannelWords } from "./channel-words.ts";
import { Secrets } from "./secrets.ts";
import { WorkspaceFolder } from "./workspace-folder.ts";

const Database = SqliteDatabase.layerConfig({
  filename: Config.String("GOODBOTS_DATABASE").pipe(Config.withDefault("data/goodbots.sqlite")),
});

const Workspace = GitWorkspace.layerConfig({ folder: WorkspaceFolder.location });

/** The tools goodbots didn't write, and how your connections stand. */
const Sources = Layer.effect(
  ToolSource.Sources,
  Effect.gen(function* () {
    const own = yield* WorkspaceFolder.ownTools;
    const connections = yield* ToolSource.Sources;

    return (install) => Effect.map(connections(install), (sources) => [own.source, ...sources]);
  }),
).pipe(
  Layer.provideMerge(
    McpConnections.layerConfig({ workspace: WorkspaceFolder.location, secrets: Secrets.folder }),
  ),
);

/** The activity log from the database, alone: pages read it, and the stores stay behind core's services. */
const Activity = Layer.effect(ActivityLog.Service, Effect.service(ActivityLog.Service));

/** The bot you talk to your agents through, running from the start. */
const Telegram = TelegramBot.layerConfig({ secrets: Secrets.folder }).pipe(
  Layer.provideMerge(Channels.layer),
  Layer.provide(WebChannelWords.layer),
);

/** Every core service the web app calls, on SQLite, the workspace folder and the model. Each layer reads its own config. */
export const layer = Telegram.pipe(
  Layer.provideMerge(Threads.layer),
  Layer.provide(Steps.layer),
  Layer.provideMerge(Toolbox.layer),
  Layer.provideMerge(SignIns.layer),
  Layer.provideMerge(Approvals.layer),
  Layer.provideMerge(Projects.layer),
  Layer.provideMerge(Memories.layer),
  Layer.provideMerge(History.layer),
  Layer.provideMerge(Sources),
  Layer.provideMerge(ModelCheck.layer),
  Layer.provideMerge(Workspace),
  Layer.provideMerge(Activity),
  Layer.provide([
    Database,
    ProviderModels.layer,
    HttpSearch.layerConfig,
    HttpWeb.layer,
    layerWebCrypto,
  ]),
  // Merged, not only provided: `/mcp` reads its token from it, outside these layers.
  Layer.provideMerge(Secrets.layer),
  Layer.provide(BunServices.layer),
);

export * as Core from "./core.ts";
