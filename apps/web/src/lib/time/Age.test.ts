// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, beforeEach, it, vi } from "vitest";
import Age from "./Age.svelte";

beforeEach(() => void vi.useFakeTimers({ now: Date.parse("2026-12-22T12:00:30.000Z") }));

afterEach(() => void vi.useRealTimers());

it("every age on a page grows by the minute, on one timer that ends with the last", async () => {
  const props = { at: "2026-12-22T12:00:00.000Z" };
  const ages = [1, 2].map(() => mount(Age, { target: document.body, props }));

  flushSync();
  assert.strictEqual(document.body.textContent, "nownow");
  assert.strictEqual(vi.getTimerCount(), 1);

  vi.advanceTimersByTime(60_000);
  flushSync();
  assert.strictEqual(document.body.textContent, "1m1m");

  await Promise.all(ages.map((age) => unmount(age)));
  assert.strictEqual(vi.getTimerCount(), 0);
});
