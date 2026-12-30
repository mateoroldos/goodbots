import { resolve } from "$app/paths";

/** The page of the memories of one place: a project's id, or "everywhere". */
export const memoryPage = (place: string) =>
  place === "everywhere"
    ? resolve("/memory/everywhere")
    : resolve("/projects/[projectId]/memory", { projectId: place });
