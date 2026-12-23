// @vitest-environment happy-dom
import { flushSync } from "svelte";
import { assert, it } from "vitest";
import { afterRevision } from "./after-revision.svelte.ts";

/** A page that holds a thread at the first revision of the first run, and counts how often it read it again. */
const page = () => {
  let latest = $state({ run: "one", count: 1 });
  let held = $state({ run: "one", count: 1 });
  let reads = 0;

  const stop = $effect.root(() =>
    afterRevision(
      () => latest,
      () => held,
      () => {
        reads += 1;
      },
    ),
  );

  flushSync();

  return {
    stop,
    reads: () => reads,
    /** The tab's connection says where the thread is now. */
    follow: (run: string, count: number) =>
      flushSync(() => {
        latest = { run, count };
      }),
    /** An answer arrives with the thread as it was then. */
    receive: (run: string, count: number) =>
      flushSync(() => {
        held = { run, count };
      }),
  };
};

it("reads a thread again once for each change, however often it is told of it", () => {
  const { follow, receive, reads, stop } = page();

  assert.strictEqual(reads(), 0);

  follow("one", 2);
  follow("one", 2);
  assert.strictEqual(reads(), 1);

  receive("one", 2);
  assert.strictEqual(reads(), 1);

  stop();
});

it("reads again when an older answer lands in place of a read on its way, or over a newer one", () => {
  const { follow, receive, reads, stop } = page();

  follow("one", 3);
  receive("one", 2);
  assert.strictEqual(reads(), 2);

  receive("one", 3);
  receive("one", 2);
  assert.strictEqual(reads(), 3);

  stop();
});

it("reads once, not without end, while the connection still tells of the run before a restart", () => {
  const { receive, reads, stop } = page();

  receive("two", 0);
  receive("two", 0);
  assert.strictEqual(reads(), 1);

  stop();
});
