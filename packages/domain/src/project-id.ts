import { PrefixedId } from "./id.ts";

/** In a file of its own, as a project names who wrote its status, and activity and threads name their project. */
export const ProjectId = PrefixedId("prj", "ProjectId");

export type ProjectId = typeof ProjectId.Type;
