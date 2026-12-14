import { Projects } from "@goodbots/core/projects";
import { Api } from "@goodbots/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

export const layer = HttpApiBuilder.group(
  Api,
  "projects",
  Effect.fn(function* (handlers) {
    const projects = yield* Projects.Service;

    return handlers.handle("list", () => projects.list);
  }),
);

export * as ProjectsHttp from "./projects.ts";
