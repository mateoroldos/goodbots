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

const writtenAt = Schema.DateTimeUtcFromString;

/**
 * An agent wrote a status: who, when, and for one of yours in which turn. One that asked you first was written before
 * you approved it.
 */
export const StatusWriting = Schema.Union([
  Schema.Struct({ by: Actor.cases.Agent, at: writtenAt, threadId: ThreadId, turnId: TurnId }),
  // goodbots knows no turn of an agent it doesn't run.
  Schema.Struct({ by: Actor.cases.Outside, at: writtenAt }),
]);

export type StatusWriting = typeof StatusWriting.Type;

/** How a project's tasks stand on its Board: under each other, or in a column for each stage. */
export const TaskLayout = Schema.Literals(["list", "columns"]);

export type TaskLayout = typeof TaskLayout.Type;

/** A goal an agent moves forward; `status` is the one sentence that says where it stands. */
export const Project = Schema.Struct({
  id: ProjectId,
  title: Text,
  status: Text,
  /** The outside text that may be behind its status. */
  statusOrigins: Schema.optionalKey(Origins),
  /** When you said its status is correct, while you stand by that: its origins then mark no thread it is given to. */
  statusCheckedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
  /**
   * Who wrote its status `first`, and who last wrote the same words `again`, once someone did. Absent while it is the one
   * goodbots gave a new project.
   */
  statusWritten: Schema.optionalKey(
    Schema.Struct({ first: StatusWriting, again: Schema.optionalKey(StatusWriting) }),
  ),
  /** Absent until you choose one: then they are a list. */
  taskLayout: Schema.optionalKey(TaskLayout),
  createdAt: Schema.DateTimeUtcFromString,
});

export type Project = typeof Project.Type;

/** What you choose when you create a project. */
export const CreateProject = Schema.Struct({
  title: Schema.Trim.pipe(Schema.decodeTo(Text)),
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
