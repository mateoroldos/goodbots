/**
 * Whether a press on a button that approves is meant. The button can arrive under a pointer or a key already on its
 * way down, as when you double-click what stood there before. So a press counts only once the button has been in its
 * `place` for half a second, the longest a double-click takes.
 */
export const pressGuard = (place: () => string | undefined) => {
  // Only another place counts, not the same one given again.
  const current = $derived(place());

  let since = performance.now();

  $effect(() => {
    void current;
    since = performance.now();
  });

  return () => performance.now() - since >= 500;
};

/** A held key repeats on whatever takes focus, so on such a button only a key pressed there counts. */
export const ignoreHeldKey = (event: KeyboardEvent) => {
  if (event.repeat && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
  }
};
