import { Api } from "@goodbots/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

export const layer = HttpApiBuilder.group(Api, "system", (handlers) =>
  Effect.succeed(handlers.handle("health", () => Effect.void)),
);

export * as SystemHttp from "./system.ts";
