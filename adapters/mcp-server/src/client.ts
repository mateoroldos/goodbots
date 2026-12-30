import { Actor } from "@goodbots/domain/activity";
import { Effect, String } from "effect";
import { McpRequestContext } from "effect/ai/McpSchema";

/** The most characters of a name goodbots keeps: a longer one would push what it asks out of sight. */
const nameChars = 64;

/** `text`, cut where it is too long for a name, never in half an emoji. */
const inShort = (text: string) =>
  text.length > nameChars ? `${text.slice(0, nameChars).replace(/[\uD800-\uDBFF]$/, "")}…` : text;

/** The calling agent, by the name it gave in its MCP handshake, such as claude-code: trimmed, short, never blank. */
export const name = Effect.map(
  McpRequestContext,
  ({ clientInfo }) => inShort(String.trim(clientInfo?.name ?? "")) || "unknown",
);

/** The calling agent, as the activity log names it. */
export const actor = Effect.map(name, (client) => Actor.cases.Outside.make({ client }));

export * as Client from "./client.ts";
