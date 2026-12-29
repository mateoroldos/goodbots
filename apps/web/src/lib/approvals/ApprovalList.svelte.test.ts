// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { assert, it } from "vitest";
import ApprovalList from "./ApprovalList.svelte";
import type { WaitingApproval } from "./approvals.remote.ts";

const waitingFor = (n: number): WaitingApproval => ({
  id: `apr_${n}`,
  who: "Randal",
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

/** The titles in the list. */
const titles = () =>
  [...document.querySelectorAll("li")].map(({ textContent }) => /Ask \d/.exec(textContent)?.[0]);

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
