import { attempt } from "#lib/attempt.ts";

/** What a press does: `act`, once at a time. It says whether that is under way, and why the last one failed, with `again` for what to do then. */
export const action = (act: () => Promise<void>, again = "Try again") => {
  let isWorking = $state(false);
  let failure = $state<string>();

  return {
    get isWorking() {
      return isWorking;
    },
    get failure() {
      return failure;
    },
    /** Never rejects: a failure is in `failure`, until the next one ends. */
    run: async () => {
      if (isWorking) {
        return;
      }

      isWorking = true;
      failure = await attempt(act, again);
      isWorking = false;
    },
    /** Drops the last failure, as when what showed it closes. */
    clear: () => {
      failure = undefined;
    },
  };
};
