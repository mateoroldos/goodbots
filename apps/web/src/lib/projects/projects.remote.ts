import { resolve } from "$app/paths";
import { command, form, query } from "$app/server";
import { Projects } from "@goodbots/core/projects";
import { CreateProject, ProjectId } from "@goodbots/domain/project";
import { error, redirect } from "@sveltejs/kit";
import { Array, Effect, Match, Option, Schema } from "effect";
import { statusOutside } from "#lib/outside/outside-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** Your projects, oldest first, each with the sentence that says where it stands. */
export const listProjects = query(() =>
  CoreRuntime.run(
    Projects.Service.use((projects) => projects.list).pipe(
      Effect.map(
        Array.map(({ id, title, status, statusOrigins, statusCheckedAt }) => ({
          id,
          title,
          status: readable(status),
          /** The same as stored, never shown: what "It's correct" is said of. */
          storedStatus: status,
          /** The outside text that may be behind its status, and whether you said it is correct. */
          outside: statusOrigins && statusOutside(statusOrigins),
          isChecked: statusCheckedAt !== undefined,
        })),
      ),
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

/** Keeps your word that a project's status, as you read it, is correct, or takes that back. */
export const checkStatus = command(
  Schema.toStandardSchemaV1(
    Schema.Struct({ projectId: ProjectId, status: Schema.String, isCorrect: Schema.Boolean }),
  ),
  ({ projectId, status, isCorrect }) =>
    CoreRuntime.run(
      Projects.Service.use((projects) => projects.checkStatus(projectId, status, isCorrect)),
      (failure) =>
        Match.valueTags(failure, {
          ProjectNotFound: () => error(404, "This project doesn't exist."),
          StatusChanged: () =>
            error(409, "An agent set another status since. Read that one first."),
        }),
    ).then(() => Promise.all([listProjects().refresh(), getProject(projectId).refresh()])),
);
