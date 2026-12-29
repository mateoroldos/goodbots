// @vitest-environment happy-dom
import { flushSync } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import { offline, onBack, watchConnection } from "./offline.svelte.ts";

let isConnected = $state(false);
let tries = 0;
let answer: Promise<void>;
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  isConnected = true;
  tries = 0;
  answer = Promise.resolve();

  stop = $effect.root(() =>
    watchConnection(
      () => {
        tries += 1;

        return answer;
      },
      () => isConnected,
    ),
  );

  flushSync();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

const turn = (to: boolean) => {
  isConnected = to;
  flushSync();
};

it("a short drop isn't offline, nor does it count towards the next", () => {
  turn(false);
  vi.advanceTimersByTime(1500);
  turn(true);
  turn(false);
  vi.advanceTimersByTime(1500);

  assert.isFalse(offline.current);
});

it("is offline once the connection stays gone, until it is back", () => {
  turn(false);
  vi.advanceTimersByTime(2000);

  assert.isTrue(offline.current);

  turn(true);

  assert.isFalse(offline.current);
});

it("opens the connection again every 5 seconds while offline, and leaves it alone once it is back", async () => {
  turn(false);
  await vi.advanceTimersByTimeAsync(12_000);

  assert.strictEqual(tries, 2);

  turn(true);
  vi.advanceTimersByTime(12_000);

  assert.strictEqual(tries, 2);
});

it("gives a try half a minute to be answered before the next, which ends it", async () => {
  answer = new Promise(() => {});

  turn(false);
  await vi.advanceTimersByTimeAsync(2000 + 5000 + 29_000);

  assert.strictEqual(tries, 1);

  await vi.advanceTimersByTimeAsync(5000);

  assert.strictEqual(tries, 2);
});

it("says each time that the connection is back, also after a drop too short to be offline", () => {
  let backs = 0;
  const leave = $effect.root(() => onBack(() => (backs += 1)));

  flushSync();
  backs = 0;

  turn(false);

  assert.strictEqual(backs, 0);

  turn(true);

  assert.strictEqual(backs, 1);

  leave();
});
