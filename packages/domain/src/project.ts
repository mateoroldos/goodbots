import { Schema } from "effect";
import { Actor } from "./activity.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project-id.ts";
import { Text } from "./text.ts";
import { ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";

export { ProjectId } from "./project-id.ts";

/** The one sentence that says where a project stands; agents read its description when they set it. */
export const ProjectStatus = Text.check(
  Schema.isMaxLength(500),
  Schema.makeFilter((status) => /^.*$/.test(status) || "Expected one line, without a line break"),
).annotate({
  description:
    "One sentence of at most 500 characters, on one line, such as: Flights booked for two of three.",
});

/**
 * Someone said a status: who, when they wrote it, and in which turn of one of your agents, which goodbots can't know of
 * one said over MCP. One that asked you first was written before you approved it.
 */
export const StatusSaid = Schema.Struct({
  by: Actor,
  at: Schema.DateTimeUtcFromString,
  source: Schema.optionalKey(Schema.Struct({ threadId: ThreadId, turnId: TurnId })),
});

export type StatusSaid = typeof StatusSaid.Type;

/** A goal an agent moves forward; `status` is the one sentence that says where it stands. */
export const Project = Schema.Struct({
  id: ProjectId,
  title: Text,
  status: Text,
  /** The outside text that may be behind its status. */
  statusOrigins: Schema.optionalKey(Origins),
  /** When you said its status is correct, while you stand by that: its origins then mark no thread it is given to. */
  statusCheckedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
  /** Who first said its status in these words. Absent while it is the one goodbots gave a new project. */
  statusWritten: Schema.optionalKey(StatusSaid),
  /** Who said it again in the same words last, once someone did. */
  statusSaidAgain: Schema.optionalKey(StatusSaid),
  createdAt: Schema.DateTimeUtcFromString,
});

export type Project = typeof Project.Type;

/** What you choose when you create a project. */
export const CreateProject = Schema.Struct({
  title: Text,
});

export type CreateProject = typeof CreateProject.Type;

export class ProjectNotFound extends Schema.TaggedError<
  ProjectNotFound,
  { readonly brand: unique symbol }
>()("ProjectNotFound", { projectId: ProjectId }, { httpApiStatus: 404 }) {}

/** Its status isn't the one you read any more, so what you said of that one doesn't count for it. */
export class StatusChanged extends Schema.TaggedError<
  StatusChanged,
  { readonly brand: unique symbol }
>()("StatusChanged", { projectId: ProjectId }, { httpApiStatus: 409 }) {}
