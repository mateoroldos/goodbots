// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import type { WaitingApproval } from "./approvals.remote.ts";
import ApprovalRow from "./ApprovalRow.svelte";
import { standingOf } from "./standing.ts";

let approved = 0;

const approval: WaitingApproval = {
  id: "apr_1",
  who: "Randal",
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
  place: "second",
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

beforeEach(() => {
  vi.useFakeTimers();
  approved = 0;
  props.place = "second";
  props.standing = open;
  row = mount(ApprovalRow, { target: document.body, props });
  flushSync();
});

afterEach(async () => {
  await unmount(row);
  vi.useRealTimers();
});

it("a row that just moved approves nothing, and approves half a second later", () => {
  vi.advanceTimersByTime(500);
  props.place = "first";
  flushSync();

  vi.advanceTimersByTime(499);
  button()?.click();

  assert.strictEqual(approved, 0);

  vi.advanceTimersByTime(1);
  button()?.click();

  assert.strictEqual(approved, 1);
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
