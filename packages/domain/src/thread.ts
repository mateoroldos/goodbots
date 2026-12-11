import { Schema } from "effect";
import { AgentId } from "./agent.ts";
import { prefixedUuidV7 } from "./id.ts";
import { ProjectId } from "./project.ts";
import { Text } from "./text.ts";

export const ThreadId = Schema.String.pipe(
  Schema.check(Schema.isPattern(prefixedUuidV7("thr"))),
  Schema.brand("ThreadId"),
);

export type ThreadId = typeof ThreadId.Type;

/** A full git commit id in the workspace repository. */
export const CommitId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9a-f]{40}$/)),
  Schema.brand("CommitId"),
);

export type CommitId = typeof CommitId.Type;

/** A conversation between you and one agent, usually inside a project. */
export const Thread = Schema.Struct({
  id: ThreadId,
  agentId: AgentId,
  projectId: Schema.optionalKey(ProjectId),
  title: Text,
  /** The workspace commit the thread started on: the instructions its agent followed. */
  startedAt: CommitId,
});

export type Thread = typeof Thread.Type;
