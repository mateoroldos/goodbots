import type { HandleClientError } from "@sveltejs/kit/hooks";
import { resolve } from "$app/paths";

/** Whether goodbots answers this browser, whatever it says. */
const answers = () =>
  fetch(resolve("/api/health"), { signal: AbortSignal.timeout(3000) }).then(
    () => true,
    () => false,
  );

/** Says what happened to a page that couldn't open: a request goodbots never answered reads as any other bug. */
export const handleError: HandleClientError = async ({ kind, error }) => {
  if (kind !== "unknown") {
    return;
  }

  reportError(error);

  return (await answers())
    ? { message: "This page broke." }
    : { status: 503, message: "Couldn't reach goodbots." };
};
