import { Agents } from "@goodbots/core/agents";
import { Api } from "@goodbots/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

export const layer = HttpApiBuilder.group(
  Api,
  "agents",
  Effect.fn(function* (handlers) {
    const agents = yield* Agents.Service;

    return handlers.handle("list", () => agents.list);
  }),
);

export * as AgentsHttp from "./agents.ts";
