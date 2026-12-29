import { isHttpError } from "@sveltejs/kit";

/** What a try that never reached goodbots says, with what to do once it can be reached. */
export const unreached = (again: string) =>
  `Couldn't reach goodbots. ${again} once you're back online.`;

/** Does `act`, and answers why it failed when it did, with what to do once goodbots can be reached: "Send again". */
export const attempt = async <Done>(act: () => Promise<Done>, again: string) => {
  try {
    await act();

    return undefined;
  } catch (error) {
    return isHttpError(error) ? error.body.message : unreached(again);
  }
};
