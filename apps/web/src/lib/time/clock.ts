import { createSubscriber } from "svelte/reactivity";

/** The time, read again `every` so many milliseconds while something on the page shows it, on one timer for them all. */
const ticking = (every: number) => {
  const subscribe = createSubscriber((update) => {
    const timer = setInterval(update, every);

    return () => clearInterval(timer);
  });

  return {
    get now() {
      subscribe();

      return Date.now();
    },
  };
};

/** By the minute. */
export const clock = ticking(60_000);

/** By the second, for what is running now. */
export const seconds = ticking(1000);
