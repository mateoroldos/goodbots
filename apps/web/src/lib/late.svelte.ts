/** Turns true once `isBusy` has been true for 400 ms: what a fast answer would only flash stays unsaid. */
export const late = (isBusy: () => boolean) => {
  let isLate = $state(false);

  $effect(() => {
    if (!isBusy()) {
      return undefined;
    }

    const timer = setTimeout(() => (isLate = true), 400);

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
