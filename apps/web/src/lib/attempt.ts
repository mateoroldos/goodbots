import { isHttpError } from "@sveltejs/kit";
import { resolve } from "$app/paths";

/** What a try that never reached goodbots says, with what to do once it can be reached. */
export const unreached = (again: string) => `Couldn't reach goodbots. ${again} once it's back.`;

/** Whether `why` is what `unreached` says. */
export const isUnreached = (why: string) => why.startsWith("Couldn't reach goodbots.");

/** Whether an answer with `status` says that goodbots is away: it is stopping, or a proxy in front of it can't reach it. */
export const isAway = (status: number) => status === 502 || status === 503 || status === 504;

/** Whether goodbots can be reached now. A proxy can answer in its place, but never that all is well. */
export const isReached = () =>
  fetch(resolve("/api/health"), { signal: AbortSignal.timeout(3000) }).then(
    ({ ok }) => ok,
    () => false,
  );

/** Does `act`, and answers why it failed when it did, with what to do once goodbots can be reached: "Send again". */
export const attempt = async <Done>(act: () => Promise<Done>, again: string) => {
  try {
    await act();

    return undefined;
  } catch (error) {
    return isHttpError(error) && !isAway(error.status) ? error.body.message : unreached(again);
  }
};
