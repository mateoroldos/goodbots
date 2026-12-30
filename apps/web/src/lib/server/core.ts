import { BunServices } from "@effect/platform-bun";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Devices } from "@goodbots/core/devices";
import { Approvals } from "@goodbots/core/approvals";
import { Channels } from "@goodbots/core/channels";
import { Files } from "@goodbots/core/files";
import { History } from "@goodbots/core/history";
import { Links } from "@goodbots/core/links";
import { Memories } from "@goodbots/core/memories";
import { ModelCheck } from "@goodbots/core/model-check";
import { Passkeys } from "@goodbots/core/passkeys";
import { Projects } from "@goodbots/core/projects";
import { Providers } from "@goodbots/core/providers";
import { Threads } from "@goodbots/core/threads";
import { ScheduleClock } from "@goodbots/core/schedule-clock";
import { Schedules } from "@goodbots/core/schedules";
import { SignIns } from "@goodbots/core/sign-ins";
import { Steps } from "@goodbots/core/steps";
import { Tasks } from "@goodbots/core/tasks";
import { Toolbox } from "@goodbots/core/toolbox";
import { ToolSource } from "@goodbots/core/tool-source";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { BunFileReader } from "@goodbots/file-reader/bun-file-reader";
import { GitWorkspace } from "@goodbots/workspace/workspace";
import { GOODBOTS_HTTP_ORIGIN } from "$app/env/private";
import { Effect, Layer } from "effect";
import { Digest, Mac } from "effect/crypto";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { McpConnections } from "@goodbots/mcp-client/connections";
import { WebAuthn } from "@goodbots/passkeys/webauthn";
import { ProviderModels } from "@goodbots/models/provider-models";
import { SavedKeys } from "@goodbots/models/saved-keys";
import { TelegramBot } from "@goodbots/telegram/bot";
import { HttpSearch } from "@goodbots/web-http/http-search";
import { HttpWeb } from "@goodbots/web-http/http-web";
import { WebChannelWords } from "./channel-words.ts";
import { Secrets } from "./secrets.ts";
import { SignInFolder } from "./sign-in-folder.ts";
import { WorkspaceFolder } from "./workspace-folder.ts";

const Database = SqliteDatabase.layerConfig({
  filename: SignInFolder.database,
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

/** The devices signed in, the passkeys that sign one in, and the address a link signs one in at, written once its folder is there. */
const SignedInDevices = Passkeys.layer.pipe(
  Layer.provideMerge(Devices.layer),
  Layer.merge(SignInFolder.announced(GOODBOTS_HTTP_ORIGIN)),
  Layer.provide([SignInFolder.links, WebAuthn.layer(GOODBOTS_HTTP_ORIGIN), Mac.layerWebCrypto]),
);

/** The bot you talk to your agents through, running from the start. */
const Telegram = TelegramBot.layerConfig({ secrets: Secrets.folder }).pipe(
  Layer.provideMerge(Channels.layer),
  Layer.provide(WebChannelWords.layer),
);

/** Every core service the web app calls, on SQLite, the workspace folder and the model. Each layer reads its own config. */
export const layer = Telegram.pipe(
  Layer.provideMerge(ScheduleClock.layer),
  Layer.provideMerge(Threads.layer),
  Layer.provideMerge(Files.layer),
  Layer.provide(Steps.layer),
  Layer.provideMerge(Toolbox.layer),
  Layer.provideMerge(SignIns.layer),
  Layer.provideMerge(SignedInDevices),
  Layer.provideMerge(Approvals.layer),
  Layer.provideMerge(Layer.mergeAll(Projects.layer, Tasks.layer, Links.layer)),
  Layer.provideMerge(Memories.layer),
  Layer.provideMerge(Schedules.layer),
  Layer.provideMerge(Providers.layer),
  Layer.provideMerge(History.layer),
  Layer.provideMerge(Sources),
  Layer.provideMerge(ModelCheck.layer),
  Layer.provideMerge(Workspace),
  Layer.provideMerge(Activity),
  Layer.provide([
    Database,
    ProviderModels.layer,
    BunFileReader.layer,
    HttpSearch.layerConfig,
    HttpWeb.layer,
    layerWebCrypto,
    Digest.layerWebCrypto,
  ]),
  // Merged, not only provided: `/mcp` reads its token from it, outside these layers.
  // The keys' own layer stands beside it, as it has to tell the environment's from the files.
  Layer.provideMerge(
    Layer.merge(Secrets.layer, SavedKeys.layerConfig({ secrets: Secrets.folder })),
  ),
  Layer.provide(BunServices.layer),
);

export * as Core from "./core.ts";
