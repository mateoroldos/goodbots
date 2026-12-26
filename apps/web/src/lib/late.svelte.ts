import { moment } from "#lib/soon.ts";

/** Turns true once `isBusy` has been true for a moment: what a fast answer would only flash stays unsaid. */
export const late = (isBusy: () => boolean) => {
  let isLate = $state(false);

  $effect(() => {
    if (!isBusy()) {
      return undefined;
    }

    const timer = setTimeout(() => (isLate = true), moment);

    return () => {
      clearTimeout(timer);
      isLate = false;
    };
  });

  return {
    get current() {
      return isLate;
    },
  };
};
