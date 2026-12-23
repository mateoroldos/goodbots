import { error } from "@sveltejs/kit";
import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { History } from "@goodbots/core/history";
import { Threads } from "@goodbots/core/threads";
import { Versions } from "@goodbots/core/versions";
import { Actor } from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import { CommitId } from "@goodbots/domain/thread";
import { Array, DateTime, Effect, Match, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** The agents you can start a thread with, each with its face, if its file has one. */
export const listAgents = query(() =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.list).pipe(
      Effect.map(Array.map(({ id, name, face }) => ({ id, name, face }))),
    ),
  ),
);

/**
 * The tools a thread offers an agent, as its rules and what the install has set up leave them: each with its rule, the
 * service that runs it, and whether only a thread in a project has it. Nothing when no agent has this id.
 */
export const agentTools = query(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.tools(agentId)),
    () => undefined,
  ),
);

/** What an agent's file tells it. Nothing when no agent has this id. */
export const agentInstructions = query(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.get(agentId)).pipe(
      Effect.map(({ instructions }) => readable(instructions.trim())),
    ),
    () => undefined,
  ),
);

/** Where to save a first agent's file. */
export const agentFolder = query(() =>
  CoreRuntime.run(Agents.Service.use((agents) => Effect.succeed(agents.folder))),
);

/** The versions that changed an agent's file, newest first: the first page, or the one after the version `after`. */
export const agentVersions = query(
  Schema.toStandardSchemaV1(Schema.Struct({ agentId: AgentId, after: Schema.optional(CommitId) })),
  ({ agentId, after }) =>
    CoreRuntime.run(
      Versions.Service.use((versions) => versions.of(agentId, after)).pipe(
        Effect.map(({ versions, hasMore }) => ({
          versions: Array.map(versions, ({ id, author, at, message }) => ({
            id,
            author,
            at: DateTime.formatIso(at),
            message,
          })),
          hasMore,
        })),
      ),
    ),
);

/**
 * What one version changed in an agent's file: each changed part, as lines of words kept, added and removed. Nothing
 * when no version with this id changed the file, which the page says in the version's place.
 */
export const versionDiff = query(
  Schema.toStandardSchemaV1(Schema.Struct({ agentId: AgentId, versionId: CommitId })),
  ({ agentId, versionId }) =>
    CoreRuntime.run(
      Versions.Service.use((versions) => versions.diff(agentId, versionId)).pipe(
        Effect.map(({ parts }) => parts),
      ),
      () => undefined,
    ),
);

/**
 * Writes an agent's file as one of its versions left it, as a new version by you, and answers whether it made one:
 * a file that already reads that way gets none. The history then starts with that version, and the agent is there
 * again if its file was gone.
 */
export const restoreVersion = command(
  Schema.toStandardSchemaV1(Schema.Struct({ agentId: AgentId, versionId: CommitId })),
  ({ agentId, versionId }) =>
    CoreRuntime.run(
      History.Service.use((history) =>
        history.restore(agentId, versionId, Actor.cases.You.make({})),
      ),
      (failure) =>
        Match.valueTags(failure, {
          VersionNotFound: () => error(404, "This version isn't in the history."),
          RestoreRefused: ({ reason }) => error(409, reason),
        }),
    ).then(async (made) => {
      // The key the page asks its first page of versions with.
      await Promise.all([
        agentVersions({ agentId, after: undefined }).refresh(),
        listAgents().refresh(),
        agentInstructions(agentId).refresh(),
        agentTools(agentId).refresh(),
      ]);

      return made;
    }),
);
