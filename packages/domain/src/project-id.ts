import { PrefixedId } from "./id.ts";

/** In a file of its own: activity and threads name their project, and a project who wrote its status. */
export const ProjectId = PrefixedId("prj", "ProjectId");

export type ProjectId = typeof ProjectId.Type;
