import { createSubscriber } from "svelte/reactivity";

const everyMinute = createSubscriber((update) => {
  const timer = setInterval(update, 60_000);

  return () => clearInterval(timer);
});

/** The time, read again each minute while something on the page shows it, on one timer for them all. */
export const clock = {
  get now() {
    everyMinute();

    return Date.now();
  },
};
