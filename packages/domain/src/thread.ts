import { Schema } from "effect";
import { AgentId } from "./agent.ts";
import { PrefixedId } from "./id.ts";
import { ProjectId } from "./project.ts";
import { Text } from "./text.ts";

export const ThreadId = PrefixedId("thr", "ThreadId");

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
  createdAt: Schema.DateTimeUtcFromString,
  /** The workspace commit the thread started on: the instructions its agent followed. Absent when the workspace had no version to name. */
  startedOn: Schema.optionalKey(CommitId),
});

export type Thread = typeof Thread.Type;

/** What you choose when you start a thread. */
export const StartThread = Schema.Struct({
  agentId: AgentId,
  projectId: Schema.optionalKey(ProjectId),
  title: Text,
});

export type StartThread = typeof StartThread.Type;

export class ThreadNotFound extends Schema.TaggedError<
  ThreadNotFound,
  { readonly brand: unique symbol }
>()("ThreadNotFound", { threadId: ThreadId }, { httpApiStatus: 404 }) {}
