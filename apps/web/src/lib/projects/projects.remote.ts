import { resolve } from "$app/paths";
import { command, form, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { Actor } from "@goodbots/domain/activity";
import { CreateProject, ProjectId } from "@goodbots/domain/project";
import type { StatusSaid } from "@goodbots/domain/project";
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

/**
 * How far to trust a project's status: who wrote it, when and in which thread, who said it again last, and what
 * happened that it may not say. It has no writer while it is the one goodbots gave a new project.
 */
export const aboutStatus = query(Schema.toStandardSchemaV1(ProjectId), (projectId) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const projects = yield* Projects.Service;
      const threads = yield* Threads.Service;

      const { statusWritten, statusSaidAgain } = yield* projects.get(projectId);
      const { unheard, ended } = yield* projects.sinceStatus(projectId);
      const agents = yield* Agents.Service.use((agents) => agents.list);

      const saidBy = ({ by, at }: StatusSaid) => ({
        who: readable(actorName(agents, by)),
        at: DateTime.formatIso(at),
      });

      const faceOf = ({ by }: StatusSaid) =>
        Actor.guards.Agent(by) ? agents.find(({ id }) => id === by.agentId)?.face : undefined;

      const source = statusWritten?.source;
      const thread = source && (yield* Effect.orDie(threads.get(source.threadId)));

      return {
        written: statusWritten && {
          ...saidBy(statusWritten),
          face: faceOf(statusWritten),
          thread: thread && { id: thread.id, title: readable(thread.title) },
        },
        saidAgain: statusSaidAgain && saidBy(statusSaidAgain),
        unheard: unheard && {
          call: callLine(
            { call: unheard.answer.call, isOutside: false },
            { project: undefined, memory: undefined, schedule: undefined },
          ),
          decision:
            unheard.answer.status === "denied" ? ("denied" as const) : ("approved" as const),
          isAfterStatus: unheard.isAfterStatus,
          isOpen: unheard.isOpen,
          waiting: unheard.waiting && {
            who: readable(agentName(agents, unheard.waiting.agentId)),
            left: unheard.waiting.left,
          },
        },
        ended,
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
