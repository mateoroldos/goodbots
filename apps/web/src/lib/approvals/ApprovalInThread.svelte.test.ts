// @vitest-environment happy-dom
import { flushSync, mount, tick, unmount } from "svelte";
import { assert, it } from "vitest";
import ApprovalInThread from "./ApprovalInThread.svelte";
import type { WaitingApproval } from "./approvals.remote.ts";
import type { Standing } from "./standing.ts";
import { standingOf } from "./standing.ts";

const approval: WaitingApproval = {
  id: "apr_1",
  who: "Randal",
  face: undefined,
  isOutside: false,
  callId: "call_1",
  call: {
    title: "Remember this",
    doing: "Remembering something",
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
};

/** Shows the card in a reply, with the keyboard on its button, and says where the keyboard is once `standing` is. */
const focusAfter = async (standing: Standing, isLast: boolean) => {
  const reply = document.createElement("div");

  document.body.append(reply);
  reply.dataset["reply"] = "";
  reply.tabIndex = -1;

  const props = $state({
    call: { title: "Remember this", detail: undefined },
    approval,
    standing: standingOf(undefined, true),
    isFirst: true,
    isLast,
    ondecide: () => undefined,
  });

  const shown = mount(ApprovalInThread, { target: reply, props });
  flushSync();
  reply.querySelector("button")?.focus();

  props.standing = standing;
  await tick();
  await tick();

  const line = reply.querySelector("[role=status]");
  const focus = [line, reply].indexOf(document.activeElement);

  await unmount(shown);
  reply.remove();

  return { says: line?.textContent.trim().split(":")[0], focus: ["line", "reply"][focus] };
};

it.each([
  ["Approved", { kind: "decided", decision: "approved" }],
  ["Declined", { kind: "decided", decision: "denied" }],
  ["Decided somewhere else", { kind: "gone", hasFailed: false }],
  ["Decided", { kind: "gone", hasFailed: true }],
] as const)(
  "a card that goes says %s, and the keyboard stays there, or with the reply after the last",
  async (says, standing) => {
    assert.deepStrictEqual(await focusAfter(standing, false), { says, focus: "line" });
    assert.deepStrictEqual(await focusAfter(standing, true), { says, focus: "reply" });
  },
);
