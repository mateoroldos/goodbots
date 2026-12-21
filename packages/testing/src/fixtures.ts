import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Settings } from "@goodbots/core/settings";
import type { Settings as SettingsValue } from "@goodbots/domain/settings";
import { Versions } from "@goodbots/core/versions";
import { Web } from "@goodbots/core/web";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Agent, AgentId, AgentNotFound } from "@goodbots/domain/agent";
import { Array, DateTime, Effect, Layer, Option, String } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";

/** A fixed time, so fixtures compare equal. */
export const noon = DateTime.makeUnsafe("2026-12-11T12:00:00Z");

/** The nth UUIDv7 of a test: ids sort in the order of `n`. */
export const uuid = (n: number) => `0193b2c4-5d6e-7f80-9a1b-${String.padStart(12, "0")(`${n}`)}`;

export const randal = Agent.make({
  id: AgentId.make("randal"),
  name: "Randal",
});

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
    Layer.succeed(Versions.Service)(Versions.Service.of({ current: Effect.succeedNone })),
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
