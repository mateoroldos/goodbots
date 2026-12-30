import type { HandleClientError } from "@sveltejs/kit/hooks";
import { isAway, isReached } from "#lib/attempt.ts";

const unreached = { status: 503, message: "Couldn't reach goodbots." };

/** Says what happened to a page that couldn't open: a request goodbots never answered reads as any other bug. */
export const handleError: HandleClientError = async ({ kind, error }) => {
  if (kind !== "unknown") {
    return isAway(error.status) ? unreached : undefined;
  }

  reportError(error);

  return (await isReached()) ? { message: "This page broke." } : unreached;
};
