import { Schema } from "effect";
import { AgentId } from "./agent.ts";
import { PrefixedId } from "./id.ts";
import { ProjectId } from "./project.ts";
import { ThreadId } from "./thread.ts";

export const ActivityId = PrefixedId("act", "ActivityId");

export type ActivityId = typeof ActivityId.Type;

/** Who did it: you, one of your agents, or goodbots itself. */
export const Actor = Schema.TaggedUnion({
  You: {},
  Agent: { agentId: AgentId },
  Goodbots: {},
});

export type Actor = typeof Actor.Type;

/** What changed in the install, beyond the conversation itself. */
export const Action = Schema.TaggedUnion({
  ProjectCreated: { projectId: ProjectId },
  ThreadStarted: { threadId: ThreadId },
});

export type Action = typeof Action.Type;

/** One entry in the install's activity log, written in the same transaction as the change it records. */
export const Activity = Schema.Struct({
  id: ActivityId,
  actor: Actor,
  action: Action,
  /** The project it happened in, so a project's activity reads without opening every action. */
  projectId: Schema.optionalKey(ProjectId),
  createdAt: Schema.DateTimeUtcFromString,
});

export type Activity = typeof Activity.Type;
