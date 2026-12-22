import { isHttpError } from "@sveltejs/kit";

/** Does `act`, and answers why it failed when it did, with what to do once goodbots can be reached: "Send again". */
export const attempt = async <Done>(act: () => Promise<Done>, again: string) => {
  try {
    await act();

    return undefined;
  } catch (error) {
    return isHttpError(error)
      ? error.body.message
      : `Couldn't reach goodbots. ${again} once you're back online.`;
  }
};
