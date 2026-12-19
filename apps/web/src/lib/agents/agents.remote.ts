import { query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Array, Effect } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";

/** The agents you can start a thread with. */
export const listAgents = query(() =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.list).pipe(
      Effect.map(Array.map(({ id, name }) => ({ id, name }))),
    ),
  ),
);

/** Where to save a first agent's file. */
export const agentFolder = query(() =>
  CoreRuntime.run(Agents.Service.use((agents) => Effect.succeed(agents.folder))),
);
