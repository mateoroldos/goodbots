import { resolve } from "$app/paths";
import { form, query } from "$app/server";
import { Projects } from "@goodbots/core/projects";
import { CreateProject, ProjectId } from "@goodbots/domain/project";
import { error, redirect } from "@sveltejs/kit";
import { Array, Effect, Option, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** Your projects, oldest first, each with the sentence that says where it stands. */
export const listProjects = query(() =>
  CoreRuntime.run(
    Projects.Service.use((projects) => projects.list).pipe(
      Effect.map(Array.map(({ id, title, status }) => ({ id, title, status: readable(status) }))),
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

/** Creates a project and opens it. */
export const createProject = form(Schema.toStandardSchemaV1(CreateProject), (input) =>
  CoreRuntime.run(Projects.Service.use((projects) => projects.create(input))).then((project) =>
    listProjects()
      .refresh()
      .then(() => redirect(303, resolve("/projects/[projectId]", { projectId: project.id }))),
  ),
);
