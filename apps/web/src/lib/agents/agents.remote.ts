import { query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Versions } from "@goodbots/core/versions";
import { AgentId } from "@goodbots/domain/agent";
import { CommitId } from "@goodbots/domain/thread";
import { Array, DateTime, Effect, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";

/** The agents you can start a thread with. */
export const listAgents = query(() =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.list).pipe(
      Effect.map(Array.map(({ id, name }) => ({ id, name }))),
    ),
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
