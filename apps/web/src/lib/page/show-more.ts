/* eslint svelte/no-navigation-without-resolve: "off" -- it stays on the page you are on; oxlint refuses a disable comment. */
import { goto } from "$app/navigation";

/** Shows this many of the page's list. Its history entry keeps the number, so Back finds your place. */
export const showMore = (shown: number) =>
  goto("", { state: { shown }, shallow: true, replace: true, persistState: true });
