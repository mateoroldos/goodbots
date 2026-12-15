import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Agent, AgentId, AgentNotFound } from "@goodbots/domain/agent";
import { DateTime, Effect, Layer, String } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";

/** A fixed time, so fixtures compare equal. */
export const noon = DateTime.makeUnsafe("2026-12-11T12:00:00Z");

/** The nth UUIDv7 of a test: ids sort in the order of `n`. */
export const uuid = (n: number) => `0193b2c4-5d6e-7f80-9a1b-${String.padStart(12, "0")(`${n}`)}`;

export const randal = Agent.make({
  id: AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-2c3d4e5f6a7b"),
  name: "Randal",
});

/** A workspace with one agent, Randal. */
export const randalOnly = Layer.succeed(Agents.Service)(
  Agents.Service.of({
    list: Effect.succeed([randal]),
    get: (agentId) =>
      agentId === randal.id
        ? Effect.succeed({ agent: randal, instructions: "You plan trips." })
        : Effect.fail(new AgentNotFound({ agentId })),
  }),
);

/** Approvals on their own database. */
export const approvals = Approvals.layer.pipe(
  Layer.provide([SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto]),
);
