// @vitest-environment happy-dom
import { flushSync, mount } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import ApprovalCard from "./ApprovalCard.svelte";

beforeEach(() => void vi.useFakeTimers());

afterEach(() => void vi.useRealTimers());

// A browser turns a tap, Enter and Space on a button into the same click, so the click stands for all of them.
it("a card that just opened takes no decision, and takes one half a second later", () => {
  const decided: Array<string> = [];

  mount(ApprovalCard, {
    target: document.body,
    props: {
      approval: {
        id: "apr_1",
        who: "claude-code",
        isOutside: true,
        call: { title: "Run", tool: "Bash", rest: [], approve: "Run", decline: "Don't run" },
        row: {
          about: undefined,
          beside: { on: undefined, project: undefined, who: "claude-code, outside goodbots" },
          quick: undefined,
        },
        thread: undefined,
        project: undefined,
        exactCall: "{}",
        reason: undefined,
        why: undefined,
        askedAt: "2026-12-22T12:00:00.000Z",
      },
      isGone: false,
      deciding: false,
      failed: undefined,
      ondecide: (decision) => void decided.push(decision),
    },
  });
  flushSync();

  const buttons = [...document.querySelectorAll("button")];

  vi.advanceTimersByTime(499);
  buttons.forEach((button) => button.click());

  assert.deepStrictEqual(decided, []);

  vi.advanceTimersByTime(1);
  buttons.forEach((button) => button.click());

  assert.deepStrictEqual(decided, ["approved", "denied"]);
});
