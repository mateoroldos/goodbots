/** Pages you are done with once you leave them: Back never opens a form you sent, or a sign-in. */
const isDone = /^\/(threads\/new|new-agent|agents\/[^/]+\/edit|sign-in|connections\/callback)$/;

/** A project's tabs are one place, as its header is the same on each. */
const placeOf = (address: string) => {
  const { pathname } = new URL(address);

  return /^\/projects\/[^/]+/.exec(pathname)?.[0] ?? pathname;
};

/** Where Back goes: that many pages back, or to a page that takes the place of the one you leave. */
type WayBack =
  | { readonly kind: "steps"; readonly steps: number }
  | { readonly kind: "above"; readonly href: string };

/**
 * The way to the place you came from, given the addresses this tab went through and which of them it is on. When you came
 * from nowhere in goodbots, as from a notification, it is the page above. That one takes the place of the one you leave,
 * or Back would return there.
 */
export const wayBack = (addresses: ReadonlyArray<string>, at: number, above: string): WayBack => {
  const here = addresses[at];

  if (here === undefined) {
    return { kind: "above", href: above };
  }

  const from = addresses.findLastIndex(
    (address, index) =>
      index < at && placeOf(address) !== placeOf(here) && !isDone.test(new URL(address).pathname),
  );

  return from === -1 ? { kind: "above", href: above } : { kind: "steps", steps: at - from };
};
