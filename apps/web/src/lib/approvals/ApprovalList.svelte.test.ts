// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, it, vi } from "vitest";
import ApprovalList from "./ApprovalList.svelte";
import type { WaitingApproval } from "./approvals.remote.ts";

const waitingFor = (n: number): WaitingApproval => ({
  id: `apr_${n}`,
  who: "Randal",
  face: undefined,
  isOutside: false,
  callId: undefined,
  call: {
    title: `Ask ${n}`,
    doing: "Asking",
    rest: [],
    approve: "Remember",
    decline: "Don't remember",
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
});

/** What a row shows of a call it can approve itself. */
const onRow: WaitingApproval["row"] = {
  kind: "approve",
  detail: "Sofi flies at noon",
  schedule: undefined,
  was: undefined,
  isAddress: false,
  on: undefined,
};

/** The titles in the list. */
const titles = () =>
  [...document.querySelectorAll("li")].map(({ textContent }) => /Ask \d/.exec(textContent)?.[0]);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const approveFirst = () =>
  document.querySelector<HTMLButtonElement>("button[aria-label^='Remember']");

const showAll = () =>
  [...document.querySelectorAll("button")].find(({ textContent }) =>
    textContent.includes("Show all"),
  );

it("a list shows the oldest first, up to its most, and the rest once you ask for all", async () => {
  const list = mount(ApprovalList, {
    target: document.body,
    props: {
      waiting: [5, 3, 1, 2, 4].map(waitingFor),
      most: 3,
      labelledby: "needs-you",
      onleave: () => undefined,
    },
  });

  flushSync();
  assert.deepStrictEqual(titles(), ["Ask 1", "Ask 2", "Ask 3"]);
  assert.strictEqual(showAll()?.textContent.trim(), "Show all 5");

  showAll()?.click();
  flushSync();
  assert.deepStrictEqual(titles(), ["Ask 1", "Ask 2", "Ask 3", "Ask 4", "Ask 5"]);
  assert.isUndefined(showAll());

  await unmount(list);
});

it("one approved from its row keeps its place, and makes room for the next", async () => {
  vi.useFakeTimers();
  // Your decision's answer is lost, so only what waits says that it was taken.
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

  const props = $state({
    waiting: [1, 2, 3, 4, 5].map((n) => ({ ...waitingFor(n), row: onRow })),
    most: 3,
    labelledby: "needs-you",
    onleave: () => undefined,
  });

  // The page has no layout here: the button is in sight.
  vi.spyOn(document, "elementFromPoint").mockImplementation(approveFirst);

  const list = mount(ApprovalList, { target: document.body, props });

  flushSync();
  vi.advanceTimersByTime(500);
  approveFirst()?.click();
  props.waiting = props.waiting.slice(1);

  await vi.waitFor(() => {
    flushSync();
    assert.deepStrictEqual(titles(), ["Ask 1", "Ask 2", "Ask 3", "Ask 4"]);
  });

  assert.strictEqual(showAll()?.textContent.trim(), "Show all 4");

  await unmount(list);
});
