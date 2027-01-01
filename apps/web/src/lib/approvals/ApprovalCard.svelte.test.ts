// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import { watchConnection } from "#lib/page/offline.svelte.ts";
import ApprovalCard from "./ApprovalCard.svelte";
import type { WaitingApproval } from "./approvals.remote.ts";
import { standingOf } from "./standing.ts";

const approval: WaitingApproval = {
  id: "apr_1",
  who: "claude-code",
  face: undefined,
  isOutside: true,
  callId: undefined,
  call: {
    title: "Run",
    doing: "Running Bash",
    others: { name: "Bash", inTitle: false },
    rest: [],
    approve: "Run",
    decline: "Don't run",
  },
  row: { kind: "review", about: undefined },
  thread: undefined,
  project: undefined,
  exactCall: "{}",
  reason: undefined,
  why: undefined,
  memories: undefined,
  isAfterOutside: false,
  askedAt: "2026-12-22T12:00:00.000Z",
};

let decided: ReadonlyArray<string> = [];

const props = $state({
  approval,
  standing: standingOf(undefined, true),
  ondecide: (decision: string) => void (decided = [...decided, decision]),
  inThread: { isFirst: false },
});

let card: Record<string, never>;

/** What a press on each button decides. */
const press = () => {
  decided = [];
  document.querySelectorAll("button").forEach((button) => button.click());

  return decided;
};

const buttons = (): ReadonlyArray<HTMLElement> => [...document.querySelectorAll("button")];

/** Puts the two buttons side by side at `top` on the screen, with nothing over them but what covers the gap. */
const place = (top: number, { isGapCovered = false } = {}) => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const at = buttons().indexOf(this);

    return at === -1 ? new DOMRect(0, top, 168, 32) : new DOMRect(at * 88, top, 80, 32);
  });

  vi.spyOn(document, "elementFromPoint").mockImplementation((x) => {
    const [approve, decline] = buttons();

    if (x > 80 && x < 88) {
      return isGapCovered ? document.body : (approve?.parentElement ?? null);
    }

    return (x < 88 ? approve : decline) ?? null;
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  place(0);
  props.standing = standingOf(undefined, true);
  props.inThread = { isFirst: false };
  props.approval = approval;
  card = mount(ApprovalCard, { target: document.body, props });
  flushSync();
});

afterEach(async () => {
  await unmount(card);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** What each filled button says. */
const filled = () =>
  [...document.querySelectorAll("button")].flatMap(({ className, textContent }) =>
    className.includes("bg-brand") ? [textContent.trim()] : [],
  );

/** Which of the two buttons the card stops Enter from pressing. */
const isStopped = (repeat: boolean) =>
  [...document.querySelectorAll("button")].map((button) => {
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat,
      bubbles: true,
      cancelable: true,
    });

    button.dispatchEvent(event);

    return event.defaultPrevented;
  });

// A browser turns a tap, Enter and Space on a button into the same click, so the click stands for all of them.
it("a card that just opened takes no decision, and takes one half a second later", () => {
  vi.advanceTimersByTime(499);
  assert.deepStrictEqual(press(), []);

  vi.advanceTimersByTime(1);
  assert.deepStrictEqual(press(), ["approved", "denied"]);
});

it("a card that just moved takes no decision, and one that only becomes first does", () => {
  vi.advanceTimersByTime(500);
  props.inThread = { isFirst: true };
  flushSync();
  assert.deepStrictEqual(press(), ["approved", "denied"]);

  place(24);
  assert.deepStrictEqual(press(), []);
});

it("what covers the gap between its buttons, as the arrow to the end does, stops neither", () => {
  place(0, { isGapCovered: true });
  press();
  vi.advanceTimersByTime(500);

  assert.deepStrictEqual(press(), ["approved", "denied"]);
});

it("a decision on its way takes no second one", () => {
  vi.advanceTimersByTime(500);
  props.standing = standingOf({ kind: "deciding", decision: "approved" }, true);
  flushSync();

  assert.deepStrictEqual(press(), []);
});

it("a card takes no decision while goodbots can't be reached, and takes one half a second after it is back", () => {
  const comeBack = $effect.root(() =>
    watchConnection(
      () => Promise.resolve(),
      () => false,
    ),
  );

  flushSync();
  vi.advanceTimersByTime(2000);
  flushSync();
  // Longer than any press waits.
  vi.advanceTimersByTime(500);
  assert.deepStrictEqual(press(), []);

  comeBack();
  flushSync();
  assert.deepStrictEqual(press(), []);

  vi.advanceTimersByTime(500);
  assert.deepStrictEqual(press(), ["approved", "denied"]);
});

// A browser presses the button on such a key unless the card stops it.
it("a key held since elsewhere presses neither button, and a fresh one does", () => {
  assert.deepStrictEqual(
    [isStopped(true), isStopped(false)],
    [
      [true, true],
      [false, false],
    ],
  );
});

it("only the first card in a thread has the filled button, which approves", () => {
  assert.deepStrictEqual(filled(), []);

  props.inThread = { isFirst: true };
  flushSync();
  assert.deepStrictEqual(filled(), ["Run"]);
});

it("a card shows all a call does: when, what it replaces, the schedule, and each param besides", () => {
  props.approval = {
    ...approval,
    call: {
      ...approval.call,
      title: "Change a schedule",
      others: undefined,
      schedule: "Morning check",
      on: "Every Monday at 07:00",
      words: "Check both.",
      was: { on: "Every hour", words: "Check my trip." },
      rest: [{ label: "Loud", value: { kind: "text", text: "true" } }],
    },
  };
  flushSync();

  const lines = [
    ...document.querySelectorAll("article p, article dt, article dd:not(:has(p))"),
  ].map(({ textContent }) => textContent.trim());

  assert.include(
    lines.join("\n"),
    ["Schedule", "Morning check", "Was", "Every hour", "Becomes", "Every Monday at 07:00"].join(
      "\n",
    ),
  );
  assert.include(
    lines.join("\n"),
    ["Was", "Check my trip.", "Becomes", "Check both.", "Loud", "true"].join("\n"),
  );
});
