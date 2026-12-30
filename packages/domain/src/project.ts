import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Origins } from "./origin.ts";
import { Text } from "./text.ts";

export const ProjectId = PrefixedId("prj", "ProjectId");

export type ProjectId = typeof ProjectId.Type;

/** The one sentence that says where a project stands; agents read its description when they set it. */
export const ProjectStatus = Text.check(
  Schema.isMaxLength(500),
  Schema.makeFilter((status) => /^.*$/.test(status) || "Expected one line, without a line break"),
).annotate({
  description:
    "One sentence of at most 500 characters, on one line, such as: Flights booked for two of three.",
});

/** A goal an agent moves forward; `status` is the one sentence that says where it stands. */
export const Project = Schema.Struct({
  id: ProjectId,
  title: Text,
  status: Text,
  /** The outside text that may be behind its status. */
  statusOrigins: Schema.optionalKey(Origins),
  /** When you said its status is correct, while you stand by that: its origins then mark no thread it is given to. */
  statusCheckedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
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
