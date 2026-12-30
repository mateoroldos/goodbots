import { on } from "svelte/events";
import { createSubscriber } from "svelte/reactivity";
import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
import { offline } from "#lib/page/offline.svelte.ts";

/** Where `element` is on the screen. None while something covers its middle, or that is out of sight. */
const placeOf = (element: HTMLElement) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  const atMiddle = document.elementFromPoint(left + width / 2, top + height / 2);

  return element.contains(atMiddle) ? { left, top } : undefined;
};

type Place = ReturnType<typeof placeOf>;

/** The most pixels a button moves in its place: it sinks by one while it is pressed. */
const slack = 2;

const isSame = (one: Place, other: Place) =>
  one !== undefined &&
  other !== undefined &&
  Math.abs(one.left - other.left) <= slack &&
  Math.abs(one.top - other.top) <= slack;

/**
 * Runs the effect that calls it again after whatever can move a button: a change to the page's elements, or what you type
 * or scroll, the window, a picture or an animation without one. One watch serves every button, at most once a frame.
 */
const afterMoves = createSubscriber((update) => {
  let frame: number | undefined;

  const moved = () => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      update();
    });
  };

  const changes = new MutationObserver(moved);

  changes.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });

  const offs = (
    ["input", "scroll", "resize", "load", "animationend", "transitionend"] as const
  ).map((name) => on(window, name, moved, { capture: true }));

  return () => {
    changes.disconnect();
    offs.forEach((off) => off());

    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
  };
});

/**
 * Whether a press on a button that approves is meant. The button can arrive under a pointer or a key already on its
 * way down, as when a line above it wraps, the page scrolls or a sheet over it closes, and what it approves can change
 * under them. So a press counts only once the button has stood in its place on the screen, in sight and for the same
 * `approval`, for half a second, the longest a double-click takes.
 */
export const pressGuard = (
  approval: () => WaitingApproval,
  button: () => HTMLElement | null | undefined,
) => {
  // Every word of it. The same words given again don't count.
  const said = $derived(JSON.stringify(approval()));

  let since = performance.now();
  let place: Place;

  const look = () => {
    const element = button();
    const now = element ? placeOf(element) : undefined;

    // From where the wait started, so many small moves count as one.
    if (!isSame(now, place)) {
      place = now;
      since = performance.now();
    }
  };

  // Once goodbots is back, what the approval would replace may be about to change.
  $effect(() => {
    void said;
    void offline.current;
    since = performance.now();
  });

  // The box you write in can cover a button you reach by the keyboard, where no press counts. A long draft covers the
  // middle of a low window too, so the button goes to the top.
  $effect(() => {
    const element = button();

    if (!element) {
      return;
    }

    return on(element, "focusin", () => {
      if (document.activeElement?.matches(":focus-visible") && !placeOf(element)) {
        element.scrollIntoView({ block: "start" });
      }
    });
  });

  $effect(() => {
    if (button()) {
      afterMoves();
      look();
    }
  });

  return (press: Event) => {
    // A move that none of those told is seen here, and starts the wait.
    look();

    // By when you let go: a busy page hears of it later.
    return place !== undefined && press.timeStamp - since >= 500;
  };
};

/** A held key repeats on whatever takes focus, so on such a button only a key pressed there counts. */
export const ignoreHeldKey = (event: KeyboardEvent) => {
  if (event.repeat && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
  }
};
