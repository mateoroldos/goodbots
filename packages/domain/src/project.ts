import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Text } from "./text.ts";

export const ProjectId = PrefixedId("prj", "ProjectId");

export type ProjectId = typeof ProjectId.Type;

/** A goal an agent moves forward; `status` is the one sentence that says where it stands. */
export const Project = Schema.Struct({
  id: ProjectId,
  title: Text,
  status: Text,
  createdAt: Schema.DateTimeUtcFromString,
});

export type Project = typeof Project.Type;

export class ProjectNotFound extends Schema.TaggedError<
  ProjectNotFound,
  { readonly brand: unique symbol }
>()("ProjectNotFound", { projectId: ProjectId }, { httpApiStatus: 404 }) {}
