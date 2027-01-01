// @vitest-environment happy-dom
import { assert, it } from "vitest";
import { action } from "./action.svelte.ts";

it("runs once at a time, and keeps why it failed until the next one starts", async () => {
  const runs: Array<PromiseWithResolvers<void>> = [];

  const saving = action(() => {
    const run = Promise.withResolvers<void>();
    runs.push(run);

    return run.promise;
  }, "Save again");

  const first = saving.run();
  await saving.run();
  assert.lengthOf(runs, 1);
  assert.isTrue(saving.isWorking);

  runs[0]?.reject(new TypeError("Failed to fetch"));
  await first;
  assert.isFalse(saving.isWorking);
  assert.strictEqual(saving.failure, "Couldn't reach goodbots. Save again once it's back.");

  const second = saving.run();
  assert.isUndefined(saving.failure);

  runs[1]?.resolve();
  await second;
  assert.isUndefined(saving.failure);
});
