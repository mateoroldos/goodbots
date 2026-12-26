// @vitest-environment happy-dom
import { flushSync } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import { late } from "./late.svelte.ts";

let isBusy = $state(false);
let slow: ReturnType<typeof late>;
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  isBusy = false;

  stop = $effect.root(() => {
    slow = late(() => isBusy);
  });
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

const turn = (to: boolean) => {
  isBusy = to;
  flushSync();
};

it("a fast answer is never late, nor does it count towards the next", () => {
  turn(true);
  vi.advanceTimersByTime(300);
  turn(false);
  turn(true);
  vi.advanceTimersByTime(300);

  assert.isFalse(slow.current);
});

it("a slow answer is late until it comes", () => {
  turn(true);
  vi.advanceTimersByTime(400);

  assert.isTrue(slow.current);

  turn(false);

  assert.isFalse(slow.current);
});
