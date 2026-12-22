// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import ApprovalRow from "./ApprovalRow.svelte";
import type { Progress } from "./progress.ts";

let approved = 0;

const props = $state({
  approval: {
    id: "apr_1",
    who: "Randal",
    isOutside: false,
    call: { title: "Remember this", rest: [], approve: "Remember", decline: "Don't remember" },
    row: {
      title: "Remember this",
      tool: undefined,
      beside: "Randal",
      quick: { detail: "Sofi flies at noon", isAddress: false, approve: "Remember" },
    },
    thread: undefined,
    project: undefined,
    exactCall: "{}",
    reason: undefined,
    why: undefined,
    askedAt: "2026-12-22T12:00:00.000Z",
  },
  isFirst: true,
  place: "second",
  // SAFETY: the tests give it others.
  progress: undefined as Progress | undefined,
  failure: undefined,
  isWaiting: true,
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
  props.progress = undefined;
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
  props.progress = { kind: "decided", decision: "denied" };
  flushSync();

  assert.isFalse(saysApproved());

  props.progress = { kind: "decided", decision: "approved" };
  flushSync();

  assert.isTrue(saysApproved());
});
