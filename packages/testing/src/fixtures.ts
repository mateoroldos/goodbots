import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Settings } from "@goodbots/core/settings";
import type { Settings as SettingsValue } from "@goodbots/domain/settings";
import { Versions } from "@goodbots/core/versions";
import { Web } from "@goodbots/core/web";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { noon, randal, uuid } from "@goodbots/database-sqlite/test-fixtures";
import type { Agent } from "@goodbots/domain/agent";
import { AgentNotFound } from "@goodbots/domain/agent";
import { Array, Effect, Layer, Option } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";

export { noon, randal, uuid };

/** The install's settings: `default` as the model, no rules and the web mark on, but for `changed`. */
export const install = (changed: Partial<SettingsValue>) =>
  Layer.succeed(Settings.Service)(
    Settings.Service.of({
      current: Effect.succeed({
        model: ["default"],
        rules: {},
        webMark: true,
        warnings: [],
        ...changed,
      }),
    }),
  );

/** A workspace with `agents`, each one told to plan trips, History off, and `default` as the settings' model. */
export const agentsOnly = (...agents: ReadonlyArray<Agent>) =>
  Layer.mergeAll(
    Layer.succeed(Versions.Service)(Versions.Service.of(Versions.none)),
    install({}),
    Layer.succeed(Agents.Service)(
      Agents.Service.of({
        folder: "/workspace/agents",
        list: Effect.succeed(agents),
        get: (agentId) =>
          Effect.fromOption(Array.findFirst(agents, ({ id }) => id === agentId)).pipe(
            Effect.map((agent) => ({ agent, instructions: "You plan trips." })),
            Effect.mapError(() => new AgentNotFound({ agentId })),
          ),
      }),
    ),
  );

/** A workspace with one agent, Randal. */
export const randalOnly = agentsOnly(randal);

/** A web with no search service set up. */
export const noSearch = Layer.succeed(
  Web.Service,
  Web.Service.of({ searcher: Option.none(), fetch: () => Effect.die("This test reads no page") }),
);

/** Approvals on their own database. */
export const approvals = Approvals.layer.pipe(
  Layer.provide([SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto]),
);
