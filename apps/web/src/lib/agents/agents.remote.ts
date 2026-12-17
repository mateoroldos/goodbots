import { query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { AgentId } from "@goodbots/domain/agent";
import { Array, Effect } from "effect";
import { layerWebCrypto, SecureRandom } from "effect/crypto/SecureRandom";
import { CoreRuntime } from "#lib/server/runtime.ts";

/** The agents you can start a thread with. */
export const listAgents = query(() =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.list).pipe(
      Effect.map(Array.map(({ id, name }) => ({ id, name }))),
    ),
  ),
);

/** Where to save a first agent's file, and an id of its own for it: two files with one id would hide one. */
export const firstAgent = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const agents = yield* Agents.Service;
      const random = yield* SecureRandom;

      return { folder: agents.folder, id: AgentId.fromUuid(yield* random.uuidV7()) };
    }).pipe(Effect.provide(layerWebCrypto)),
  ),
);
