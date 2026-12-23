import { Actor } from "@goodbots/domain/activity";
import { Effect, String } from "effect";
import { McpRequestContext } from "effect/ai/McpSchema";

/** The calling agent, by the name it gave in its MCP handshake, such as claude-code: trimmed, never blank. */
export const name = Effect.map(
  McpRequestContext,
  ({ clientInfo }) => String.trim(clientInfo?.name ?? "") || "unknown",
);

/** The calling agent, as the activity log names it. */
export const actor = Effect.map(name, (client) => Actor.cases.Outside.make({ client }));

export * as Client from "./client.ts";
