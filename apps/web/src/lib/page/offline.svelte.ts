import { untrack } from "svelte";

/** How long the tab's connection may be gone, in milliseconds: opening it, or a short drop, takes less. */
const patience = 2000;

/** How long goodbots may take to answer a try, in milliseconds. Another try before that would end it. */
const answerWithin = 30_000;

let isLost = $state(false);
let isOffline = $state(false);

/** Whether goodbots can't be reached: it is stopped, or this device has no way to it. */
export const offline = {
  get current() {
    return isOffline;
  },
};

/** Runs `act` each time the connection is back, however short the drop: what a failed try says is out of date then. */
export const onBack = (act: () => void) => {
  let wasLost = false;

  $effect(() => {
    if (!isLost && wasLost) {
      untrack(act);
    }

    wasLost = isLost;
  });
};

/**
 * Keeps `offline` current for the whole tab, by whether the one connection the layout keeps `isConnected`, and opens that
 * one with `reconnect` for as long as it is gone: at once, then within 5 seconds of a try that failed, or once one had
 * long enough to answer. Kit opens a lost connection again by itself, but not always: it waits for the network after the
 * browser says there is none, though goodbots may run on this device; it has closed the connection when you were about
 * to leave the page and stayed; and it stops at an answer that isn't goodbots', the 502 of a proxy in front of it.
 */
export const watchConnection = (reconnect: () => Promise<void>, isConnected: () => boolean) => {
  $effect(() => {
    if (isConnected()) {
      return undefined;
    }

    isLost = true;

    let again: ReturnType<typeof setInterval> | undefined;
    let triedAt: number | undefined;

    const tryAgain = async () => {
      if (triedAt !== undefined && performance.now() - triedAt < answerWithin) {
        return;
      }

      const mine = performance.now();

      triedAt = mine;
      await reconnect();

      if (triedAt === mine) {
        triedAt = undefined;
      }
    };

    const timer = setTimeout(() => {
      isOffline = true;
      void tryAgain();
      again = setInterval(() => void tryAgain(), 5000);
    }, patience);

    return () => {
      clearTimeout(timer);
      clearInterval(again);
      isLost = false;
      isOffline = false;
    };
  });
};
