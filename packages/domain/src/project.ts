import { Schema } from "effect";
import { prefixedUuidV7 } from "./id.ts";
import { Text } from "./text.ts";

export const ProjectId = Schema.String.pipe(
  Schema.check(Schema.isPattern(prefixedUuidV7("prj"))),
  Schema.brand("ProjectId"),
);

export type ProjectId = typeof ProjectId.Type;

/** A goal an agent moves forward; `status` is the one sentence that says where it stands. */
export const Project = Schema.Struct({
  id: ProjectId,
  title: Text,
  status: Text,
});

export type Project = typeof Project.Type;
