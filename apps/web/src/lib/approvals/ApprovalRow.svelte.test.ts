// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import { watchConnection } from "#lib/page/offline.svelte.ts";
import type { WaitingApproval } from "./approvals.remote.ts";
import ApprovalRow from "./ApprovalRow.svelte";
import { standingOf } from "./standing.ts";

let approved = 0;

const approval: WaitingApproval = {
  id: "apr_1",
  who: "Randal",
  face: undefined,
  isOutside: false,
  callId: undefined,
  call: {
    title: "Remember this",
    doing: "Remembering something",
    rest: [],
    approve: "Remember",
    decline: "Don't remember",
  },
  row: {
    kind: "approve",
    detail: "Sofi flies at noon",
    schedule: undefined,
    was: undefined,
    isAddress: false,
    on: undefined,
  },
  thread: undefined,
  project: undefined,
  exactCall: "{}",
  reason: undefined,
  why: undefined,
  memories: undefined,
  isAfterOutside: false,
  askedAt: "2026-12-22T12:00:00.000Z",
};

const open = standingOf(undefined, true);

const props = $state({
  approval,
  standing: open,
  onopen: () => undefined,
  onapprove: () => void (approved += 1),
});

let row: Record<string, never>;

const saysApproved = () => document.body.textContent.includes("Approved");

const button = () => document.querySelector<HTMLButtonElement>("button[aria-label^='Remember']");

/** Whether the row stops `key` from pressing its button. */
const isStopped = (key: string, repeat: boolean) => {
  const event = new KeyboardEvent("keydown", { key, repeat, bubbles: true, cancelable: true });

  button()?.dispatchEvent(event);

  return event.defaultPrevented;
};

/** Puts the button at `top` on the screen, under `cover` when there is one. */
const place = (top: number, cover?: Element) => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, top, 80, 32),
  );
  vi.spyOn(document, "elementFromPoint").mockImplementation(() => cover ?? button());
};

beforeEach(() => {
  vi.useFakeTimers();
  place(0);
  approved = 0;
  props.approval = approval;
  props.standing = open;
  row = mount(ApprovalRow, { target: document.body, props });
  flushSync();
});

afterEach(async () => {
  await unmount(row);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Lets the page's next frame come, when the guard sees what moved. */
const nextFrame = () => {
  vi.advanceTimersToNextFrame();
  flushSync();
};

/** Whether a press approves only from half a second on. */
const waits = () => {
  vi.advanceTimersByTime(499);
  button()?.click();

  const early = approved;

  vi.advanceTimersByTime(1);
  button()?.click();

  return early === 0 && approved === 1;
};

it.each(["scroll", "resize", "animationend"])(
  "a row approves nothing until half a second after a %s moved it on the screen",
  (event) => {
    vi.advanceTimersByTime(500);
    place(24);
    document.body.dispatchEvent(new Event(event, { bubbles: event !== "scroll" }));
    nextFrame();

    assert.isTrue(waits());
  },
);

it("a row approves nothing until half a second after what covered its button is gone", () => {
  place(0, document.body);
  window.dispatchEvent(new Event("resize"));
  nextFrame();
  vi.advanceTimersByTime(500);
  button()?.click();

  assert.strictEqual(approved, 0);

  place(0);
  window.dispatchEvent(new Event("resize"));
  nextFrame();

  assert.isTrue(waits());
});

it("a row approves nothing until half a second after a change elsewhere on the page moved it", async () => {
  vi.advanceTimersByTime(500);
  place(24);
  document.body.append("A line above it wraps.");
  await Promise.resolve();
  nextFrame();

  assert.isTrue(waits());
});

it("a press made too soon approves nothing, however late a busy page hears of it", () => {
  vi.advanceTimersByTime(499);

  const press = new MouseEvent("click", { bubbles: true });

  vi.advanceTimersByTime(1000);
  button()?.dispatchEvent(press);

  assert.strictEqual(approved, 0);
});

it("a button the keyboard reaches comes in sight when something covers it", () => {
  const scrolled = vi.spyOn(HTMLElement.prototype, "scrollIntoView");

  vi.spyOn(HTMLElement.prototype, "matches").mockReturnValue(true);
  button()?.focus();

  assert.strictEqual(scrolled.mock.calls.length, 0);

  button()?.blur();
  place(0, document.body);
  button()?.focus();

  assert.strictEqual(scrolled.mock.calls.length, 1);
});

// A button sinks by a pixel while it is pressed.
it("a press that moves the button by a pixel still approves", () => {
  vi.advanceTimersByTime(500);
  place(1);
  button()?.click();

  assert.strictEqual(approved, 1);
});

it("a row that moved without a sign of it approves nothing on the first press", () => {
  vi.advanceTimersByTime(500);
  place(24);
  button()?.click();

  assert.strictEqual(approved, 0);
  assert.isTrue(waits());
});

it("a row approves nothing until half a second after its words changed, or it could be approved at all", () => {
  props.approval = { ...approval, row: { kind: "review", about: undefined } };
  flushSync();
  vi.advanceTimersByTime(500);
  props.approval = approval;
  flushSync();

  assert.isTrue(waits());

  approved = 0;
  props.approval = { ...approval, call: { ...approval.call, title: "Remember that" } };
  flushSync();

  assert.isTrue(waits());
});

it("a row approves nothing while goodbots can't be reached, and approves half a second after it is back", () => {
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
  button()?.click();

  assert.strictEqual(approved, 0);

  comeBack();
  flushSync();

  assert.isTrue(waits());
});

// A browser presses the button on such a key unless the row stops it.
it("a key held since elsewhere doesn't press the button, and a fresh one does", () => {
  assert.deepStrictEqual(
    [
      isStopped("Enter", true),
      isStopped(" ", true),
      isStopped("Enter", false),
      isStopped(" ", false),
    ],
    [true, true, false, false],
  );
});

it("a row says Approved only once you approved it, not while a call you denied is still listed", () => {
  props.standing = { kind: "decided", decision: "denied" };
  flushSync();

  assert.isFalse(saysApproved());

  props.standing = { kind: "decided", decision: "approved" };
  flushSync();

  assert.isTrue(saysApproved());
});

it("a row to approve shows the status it replaces before the new one, and the schedule it is about", () => {
  props.approval = {
    ...approval,
    row: {
      kind: "approve",
      detail: "Booked",
      schedule: "Morning check",
      was: "Looking",
      isAddress: false,
      on: "Every hour",
    },
  };
  flushSync();

  const said = document.querySelector("[data-approval]")?.textContent.replaceAll(/[\s→]+/g, " ");

  assert.include(said, "Looking becomes Booked");
  assert.include(said, "ScheduleMorning check");
  assert.include(said, "Every hour");
});

const opens = () => document.querySelector("[data-approval]")?.textContent.trim() ?? "";

it("an outside agent that took the name of one of yours has no face", () => {
  assert.isFalse(opens().startsWith("Remember this"));

  props.approval = { ...approval, isOutside: true };
  flushSync();

  assert.isTrue(opens().startsWith("Remember this"));
});
