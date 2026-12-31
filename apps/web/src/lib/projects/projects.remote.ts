import { resolve } from "$app/paths";
import { command, form, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { Actor } from "@goodbots/domain/activity";
import { Requester } from "@goodbots/domain/approval";
import { CreateProject, ProjectId, TaskLayout } from "@goodbots/domain/project";
import type { StatusWriting } from "@goodbots/domain/project";
import { error, redirect } from "@sveltejs/kit";
import { Array, DateTime, Effect, Match, Option, Schema } from "effect";
import { actorName } from "#lib/agents/actor-name.ts";
import { agentName } from "#lib/agents/agent-name.ts";
import { statusOutside } from "#lib/outside/outside-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
import { problemOf } from "#lib/threads/lines.ts";
import { callLine } from "#lib/tools/call-view.ts";

/** Your projects, oldest first, each with the sentence that says where it stands. */
export const listProjects = query(() =>
  CoreRuntime.run(
    Projects.Service.use((projects) => projects.list).pipe(
      Effect.map(
        Array.map(
          ({
            id,
            title,
            status,
            statusOrigins,
            statusCheckedAt,
            statusWritten,
            taskLayout = "list",
          }) => ({
            id,
            title,
            status: readable(status),
            /** The same as stored, never shown: what "It's correct" is said of. */
            storedStatus: status,
            /** Whether someone wrote its status, or it is the one goodbots gave it. */
            hasStatus: statusWritten !== undefined,
            /** The outside text that may be behind its status, and whether you said it is correct. */
            outside: statusOrigins && statusOutside(statusOrigins),
            isChecked: statusCheckedAt !== undefined,
            taskLayout,
          }),
        ),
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

/**
 * How far to trust a project's status: who wrote it first, when and in which thread, who wrote it again last, and what
 * happened that it may not say. It has no writer while it is the one goodbots gave a new project.
 */
export const aboutStatus = query(Schema.toStandardSchemaV1(ProjectId), (projectId) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const threads = yield* Threads.Service;

      const project = yield* projects.get(projectId);
      const { missed, finishedThreads } = yield* projects.sinceStatus(project);
      const agents = yield* Agents.Service.use((agents) => agents.list);

      const writtenBy = ({ by, at }: StatusWriting) => ({
        who: readable(actorName(agents, by)),
        at: DateTime.formatIso(at),
      });

      const faceOf = ({ by }: StatusWriting) =>
        Actor.guards.Agent(by) ? agents.find(({ id }) => id === by.agentId)?.face : undefined;

      const { first, again } = project.statusWritten ?? {};

      const thread =
        first && "threadId" in first ? yield* Effect.orDie(threads.get(first.threadId)) : undefined;

      return {
        written: first && {
          ...writtenBy(first),
          face: faceOf(first),
          thread: thread && { id: thread.id, title: readable(thread.title) },
        },
        writtenAgain: again && writtenBy(again),
        missed: missed && {
          call: callLine(
            {
              call: missed.approval.call,
              isOutside: Requester.guards.Outside(missed.approval.requester),
            },
            { project: undefined, memory: undefined, schedule: undefined },
          ),
          decision: missed.decision,
          isAfterStatus: missed.isAfterStatus,
          isUnsettled: missed.isUnsettled,
          waiting: missed.waiting && {
            who: readable(agentName(agents, missed.waiting.agentId)),
            left: missed.waiting.left,
          },
        },
        finishedThreads,
      };
    }),
    () => error(404, "This project doesn't exist."),
  ),
);

/** The threads where an agent works, the first to start first, and those where one failed, the newest first. */
export const projectWork = query(Schema.toStandardSchemaV1(ProjectId), (projectId) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const { working, failed } = yield* Projects.Service.use((projects) =>
        projects.work(projectId),
      );

      const agents = yield* Agents.Service.use((agents) => agents.list);

      const inThread = ({ thread }: (typeof working)[number]) => ({
        threadId: thread.id,
        title: readable(thread.title),
        agent: readable(agentName(agents, thread.agentId)),
      });

      return {
        working: Array.map(working, (last) => ({
          ...inThread(last),
          since: DateTime.formatIso(last.turn.updatedAt),
        })),
        failed: Array.map(failed, (last) => ({ ...inThread(last), why: problemOf(last.turn) })),
      };
    }),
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

/** Keeps how a project's tasks stand on its Board. */
export const setTaskLayout = command(
  Schema.toStandardSchemaV1(Schema.Struct({ projectId: ProjectId, layout: TaskLayout })),
  ({ projectId, layout }) =>
    CoreRuntime.run(
      Projects.Service.use((projects) => projects.setTaskLayout(projectId, layout)),
      () => error(404, "This project doesn't exist."),
    ).then(() => Promise.all([listProjects().refresh(), getProject(projectId).refresh()])),
);
