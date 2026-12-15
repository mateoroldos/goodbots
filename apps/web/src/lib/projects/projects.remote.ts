import { query } from "$app/server";
import { Projects } from "@goodbots/core/projects";
import { ProjectId } from "@goodbots/domain/project";
import { error } from "@sveltejs/kit";
import { Array, Effect, Option, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";

/** Your projects, oldest first, each with the sentence that says where it stands. */
export const listProjects = query(() =>
  CoreRuntime.run(
    Projects.Service.use((projects) => projects.list).pipe(
      Effect.map(Array.map(({ id, title, status }) => ({ id, title, status }))),
    ),
  ),
);

/** One project, or a 404 when there is none with that id. */
export const getProject = query(Schema.toStandardSchemaV1(ProjectId), (projectId) =>
  listProjects().then((projects) =>
    Option.getOrElse(
      Array.findFirst(projects, ({ id }) => id === projectId),
      () => error(404, "This project doesn't exist."),
    ),
  ),
);
