import { Api } from "@goodbots/domain/api";
import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AgentsHttp } from "./agents.ts";
import { ProjectsHttp } from "./projects.ts";
import { SystemHttp } from "./system.ts";
import { ThreadsHttp } from "./threads.ts";

/** Every handler group of the API. Needs core's services, so tests can run it over memory stores. */
export const layer = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([ProjectsHttp.layer, AgentsHttp.layer, ThreadsHttp.layer, SystemHttp.layer]),
);

export * as ApiHttp from "./api.ts";
