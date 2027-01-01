// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { assert, it, onTestFinished } from "vitest";
import type { WaitingApproval } from "./approvals.remote.ts";
import ApprovalSheet from "./ApprovalSheet.svelte";
import { standingOf } from "./standing.ts";

const approval: WaitingApproval = {
  id: "apr_1",
  who: "Randal",
  face: undefined,
  isOutside: false,
  callId: undefined,
  call: {
    title: "Run",
    doing: "Running Bash",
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

/** What the sheet opens with: who asks. */
const asker = () => document.querySelector("[role=dialog] p")?.textContent.trim() ?? "";

it("an outside agent that took the name of one of yours has no face or initial in the sheet", () => {
  const props = $state({
    approval,
    open: true,
    standing: standingOf(undefined, true),
    ondecide: () => undefined,
    onclose: () => undefined,
    onrefocus: () => undefined,
  });

  const sheet = mount(ApprovalSheet, { target: document.body, props });
  onTestFinished(() => unmount(sheet));
  flushSync();

  assert.isTrue(asker().startsWith("RRandal"));

  props.approval = { ...approval, isOutside: true };
  flushSync();

  assert.isTrue(asker().startsWith("Randal, outside goodbots"));
});
