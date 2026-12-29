/* eslint svelte/no-navigation-without-resolve: "off" -- `resolve` starts the address; oxlint refuses a disable comment. */
import { goto } from "$app/navigation";
import { resolve } from "$app/paths";

/** Shows one project's files, or every file for "". In the address, where a new thread reads the project you look at. */
export const showProject = (projectId: string) =>
  goto(`${resolve("/files")}${projectId === "" ? "" : `?projectId=${projectId}`}`, {
    replace: true,
    reset: false,
  });
